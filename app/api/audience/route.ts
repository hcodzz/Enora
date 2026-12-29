import { NextResponse } from "next/server";
import { getDemoCreator, getSupabaseAdmin } from "@/lib/supabase";
import type {
  AudienceResponse,
  AudienceSnapshotRow,
  CommentRow,
  QuestionCluster,
} from "@/lib/types";

export const dynamic = "force-dynamic";

function normalizeTopicKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[?!.]+$/, "");
}

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);

    const { data: snapshots, error: snapError } = await supabase
      .from("audience_snapshots")
      .select("*")
      .eq("creator_id", creator.id)
      .order("snapshot_date", { ascending: false })
      .limit(2);

    if (snapError) {
      throw new Error(`Failed to load audience snapshots: ${snapError.message}`);
    }

    const { data: questionRows, error: commentsError } = await supabase
      .from("comments")
      .select("id, post_id, author_handle, body, sentiment, is_question, question_topic, likes, created_at, posts!inner(creator_id)")
      .eq("posts.creator_id", creator.id)
      .eq("is_question", true)
      .order("likes", { ascending: false });

    if (commentsError) {
      throw new Error(`Failed to load question comments: ${commentsError.message}`);
    }

    const clusters = new Map<string, { displayTopic: string; rows: CommentRow[] }>();
    for (const row of (questionRows ?? []) as CommentRow[]) {
      const rawTopic = row.question_topic?.trim() || "Other question";
      const key = normalizeTopicKey(rawTopic);
      const existing = clusters.get(key) ?? { displayTopic: rawTopic, rows: [] };
      existing.rows.push(row);
      clusters.set(key, existing);
    }

    const topQuestions: QuestionCluster[] = Array.from(clusters.values())
      .map((cluster) => ({
        topic: cluster.displayTopic,
        count: cluster.rows.length,
        examples: cluster.rows.slice(0, 2).map((r) => ({
          id: r.id,
          author_handle: r.author_handle,
          body: r.body,
          likes: r.likes,
          created_at: r.created_at,
        })),
      }))
      .sort((a, b) => b.count - a.count);

    const typedSnapshots = (snapshots ?? []) as AudienceSnapshotRow[];

    const response: AudienceResponse = {
      creator,
      latestSnapshot: typedSnapshots[0] ?? null,
      previousSnapshot: typedSnapshots[1] ?? null,
      topQuestions,
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load audience data";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
