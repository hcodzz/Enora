import { NextRequest, NextResponse } from "next/server";
import {
  buildHeatmap,
  engagementRate,
  getBaselines,
  toIstDayAndHour,
} from "@/lib/analytics";
import { generateCompletion } from "@/lib/llm";
import {
  fetchCreatorPostsWithDetails,
  getDemoCreator,
  getSupabaseAdmin,
} from "@/lib/supabase";
import type {
  CommentRow,
  PostMortemAnalysis,
  PostMortemResponse,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function extractJsonObject(raw: string): PostMortemAnalysis | null {
  try {
    const cleaned = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned) as Partial<PostMortemAnalysis>;
    if (!parsed.headline || !parsed.explanation) return null;
    return {
      verdict:
        parsed.verdict === "overperformed" ||
        parsed.verdict === "underperformed" ||
        parsed.verdict === "on_baseline"
          ? parsed.verdict
          : "on_baseline",
      headline: parsed.headline,
      explanation: parsed.explanation,
      drivers: Array.isArray(parsed.drivers) ? parsed.drivers : [],
      commentTakeaways: Array.isArray(parsed.commentTakeaways)
        ? parsed.commentTakeaways
        : [],
      nextAction: parsed.nextAction ?? "Test a follow-up variation next week.",
    };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { postId?: string };
    const postId = body.postId?.trim();
    if (!postId) {
      return NextResponse.json({ error: "postId is required" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);
    const posts = await fetchCreatorPostsWithDetails(supabase, creator.id);

    const target = posts.find((p) => p.id === postId);
    if (!target) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    const baseline = getBaselines(posts);
    const { heatmap } = buildHeatmap(posts);
    const { day, hour } = toIstDayAndHour(target.posted_at);
    const slotCell = heatmap.find((c) => c.day === day && c.hour === hour);

    const postEng = engagementRate(target.metrics);
    const viewsMultiplier =
      baseline.avgViews > 0
        ? Math.round((target.metrics.views / baseline.avgViews) * 100) / 100
        : 1;
    const engagementMultiplier =
      baseline.avgEngagementRate > 0
        ? Math.round((postEng / baseline.avgEngagementRate) * 100) / 100
        : 1;
    const watchPctDelta =
      target.format === "reel" && baseline.avgWatchPct > 0
        ? Math.round((target.metrics.avg_watch_pct - baseline.avgWatchPct) * 10) / 10
        : null;

    const { data: commentsData, error: commentsErr } = await supabase
      .from("comments")
      .select("*")
      .eq("post_id", postId)
      .order("likes", { ascending: false })
      .limit(12);

    if (commentsErr) {
      throw new Error(`Failed to load post comments: ${commentsErr.message}`);
    }

    const sampleComments = (commentsData ?? []) as CommentRow[];

    const prompt = JSON.stringify(
      {
        creator: {
          handle: creator.handle,
          niche: creator.niche,
        },
        creatorBaseline: {
          avgViews: baseline.avgViews,
          avgEngagementRatePct: Number((baseline.avgEngagementRate * 100).toFixed(2)),
          avgReelWatchPct: baseline.avgWatchPct,
        },
        post: {
          title: target.title,
          caption: target.caption,
          format: target.format,
          style: target.style,
          durationSec: target.duration_sec,
          postedAtIst: `${DAY_NAMES[day]} ${hour}:00 IST`,
          tags: target.tags,
          metrics: {
            views: target.metrics.views,
            reach: target.metrics.reach,
            likes: target.metrics.likes,
            comments: target.metrics.comments,
            shares: target.metrics.shares,
            saves: target.metrics.saves,
            avgWatchPct: target.metrics.avg_watch_pct,
            engagementRatePct: Number((postEng * 100).toFixed(2)),
          },
          vsBaseline: {
            viewsMultiplier,
            engagementMultiplier,
            watchPctDelta,
            timeSlotScore: slotCell?.score ?? null,
          },
        },
        sampleComments: sampleComments.map((c) => ({
          body: c.body,
          sentiment: c.sentiment,
          isQuestion: c.is_question,
          questionTopic: c.question_topic,
        })),
      },
      null,
      2
    );

    const { text, modelUsed } = await generateCompletion({
      system:
        "You are Enora, a sharp social media performance analyst for Indian food creator Ananya Rao (@hyderabad.rasoi). " +
        "Analyze why the given post overperformed, matched baseline, or underperformed compared to the creator's 90-day baseline. " +
        "Cite exact numbers (multipliers, engagement %, watch %, posting time in IST, hook style, format/style, and comment signals). " +
        "Return ONLY valid JSON with keys: " +
        '{"verdict":"overperformed"|"on_baseline"|"underperformed","headline":string,"explanation":string,' +
        '"drivers":[{"factor":string,"impact":"positive"|"negative"|"neutral","detail":string}],"commentTakeaways":string[],"nextAction":string}.',
      prompt,
      temperature: 0.25,
      maxTokens: 1000,
      jsonMode: true,
    });

    const fallbackVerdict: PostMortemAnalysis["verdict"] =
      engagementMultiplier >= 1.15
        ? "overperformed"
        : engagementMultiplier <= 0.85
          ? "underperformed"
          : "on_baseline";

    const analysis = extractJsonObject(text) ?? {
      verdict: fallbackVerdict,
      headline: `${target.title} performed at ${engagementMultiplier}x baseline engagement.`,
      explanation: text || "Analysis generated from post metrics vs creator baseline.",
      drivers: [
        {
          factor: "Engagement vs Baseline",
          impact:
            engagementMultiplier >= 1.1
              ? "positive"
              : engagementMultiplier <= 0.9
                ? "negative"
                : "neutral",
          detail: `${(postEng * 100).toFixed(2)}% engagement vs ${(baseline.avgEngagementRate * 100).toFixed(2)}% baseline (${engagementMultiplier}x).`,
        },
      ],
      commentTakeaways: sampleComments.slice(0, 2).map((c) => c.body),
      nextAction: "Compare this hook and IST posting slot against your top-performing Tue/Fri 6-8 PM Tutorial reels.",
    };

    const response: PostMortemResponse = {
      post: {
        ...target,
        engagementRate: Math.round(postEng * 10000) / 10000,
        vsBaselineMultiplier: engagementMultiplier,
      },
      baseline,
      metricsVsBaseline: {
        viewsMultiplier,
        engagementMultiplier,
        watchPctDelta,
        slotScore: slotCell?.score ?? null,
      },
      commentsCount: sampleComments.length,
      sampleComments,
      analysis,
      modelUsed,
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate post-mortem";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
