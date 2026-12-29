import { NextRequest, NextResponse } from "next/server";
import {
  buildHeatmap,
  detectFatigue,
  getBaselines,
  styleRollup,
  summarize,
} from "@/lib/analytics";
import { runToolChat, type LlmToolHandler } from "@/lib/llm";
import { ensureMemoryBank, recallMemories, retainMemory } from "@/lib/memory";
import {
  fetchCreatorPostsWithDetails,
  getDemoCreator,
  getSupabaseAdmin,
} from "@/lib/supabase";
import type {
  ChatMessageRow,
  ChatResponse,
  ExperimentRow,
  MemoryItem,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);

    const { data, error } = await supabase
      .from("chat_messages")
      .select("*")
      .eq("creator_id", creator.id)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) {
      throw new Error(`Failed to load chat messages: ${error.message}`);
    }

    return NextResponse.json({
      creator,
      messages: (data ?? []) as ChatMessageRow[],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load chat history";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { message?: string };
    const userText = body.message?.trim();
    if (!userText) {
      return NextResponse.json({ error: "message is required" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);

    // 1. Load recent chat history before saving the new turn
    const { data: historyData } = await supabase
      .from("chat_messages")
      .select("role, content")
      .eq("creator_id", creator.id)
      .order("created_at", { ascending: false })
      .limit(10);

    const recentHistory = ((historyData ?? []) as Array<{ role: "user" | "assistant"; content: string }>).reverse();

    // 2. Persist user message
    const { error: userSaveErr } = await supabase.from("chat_messages").insert({
      creator_id: creator.id,
      role: "user",
      content: userText,
    });
    if (userSaveErr) {
      throw new Error(`Failed to save user message: ${userSaveErr.message}`);
    }

    // 3. Recall relevant long-term memories from Hindsight (graceful fallback if unavailable)
    let memoriesUsed: MemoryItem[] = [];
    let memoryWarning: string | undefined;
    try {
      memoriesUsed = await recallMemories(userText, { budget: "mid", maxTokens: 1200 });
    } catch (err) {
      memoryWarning = err instanceof Error ? err.message : "Hindsight memory recall unavailable";
    }

    // 4. Load experiments snapshot for system context
    const { data: expData } = await supabase
      .from("experiments")
      .select("*")
      .eq("creator_id", creator.id)
      .order("start_date", { ascending: false })
      .limit(10);
    const experiments = (expData ?? []) as ExperimentRow[];

    // 5. Build Groq tool handlers
    const tools: LlmToolHandler[] = [
      {
        definition: {
          type: "function",
          function: {
            name: "get_analytics_summary",
            description:
              "Fetch the creator's 7-day or 30-day reach/engagement summary, top IST posting slots, winning styles/hooks, and fatigue alerts.",
            parameters: {
              type: "object",
              properties: {
                days: {
                  type: "number",
                  enum: [7, 30],
                  description: "Lookback window in days (7 or 30).",
                },
              },
            },
          },
        },
        execute: async (args) => {
          const days = args.days === 7 ? 7 : 30;
          const posts = await fetchCreatorPostsWithDetails(supabase, creator.id);
          const baseline = getBaselines(posts);
          const summary = summarize(posts, days);
          const { topSlots } = buildHeatmap(posts);
          const styles = styleRollup(posts).slice(0, 8);
          const fatigue = detectFatigue(posts);
          return {
            output: { baseline, summary, topSlots, topStyles: styles, fatigue },
            summary: `Loaded ${days}d analytics (${summary.postCount} posts, top slot: ${topSlots[0]?.label ?? "n/a"})`,
          };
        },
      },
      {
        definition: {
          type: "function",
          function: {
            name: "get_audience_insights",
            description:
              "Fetch audience demographics (top locations, age groups, peak active hours in IST) and top repeated questions from comments.",
            parameters: { type: "object", properties: {} },
          },
        },
        execute: async () => {
          const { data: snaps } = await supabase
            .from("audience_snapshots")
            .select("*")
            .eq("creator_id", creator.id)
            .order("snapshot_date", { ascending: false })
            .limit(1);

          const { data: qRows } = await supabase
            .from("comments")
            .select("question_topic, body, posts!inner(creator_id)")
            .eq("posts.creator_id", creator.id)
            .eq("is_question", true);

          const counts = new Map<string, number>();
          for (const r of (qRows ?? []) as Array<{ question_topic: string | null }>) {
            const k = r.question_topic?.trim() || "Other";
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
          const topQuestions = Array.from(counts.entries())
            .map(([topic, count]) => ({ topic, count }))
            .sort((a, b) => b.count - a.count);

          return {
            output: { snapshot: snaps?.[0] ?? null, topQuestions },
            summary: `Loaded audience snapshot & ${topQuestions.length} question clusters`,
          };
        },
      },
      {
        definition: {
          type: "function",
          function: {
            name: "recall_memories",
            description:
              "Search the creator's long-term Hindsight memory bank ('creator-demo') for past advice, goals, preferences, or experiment takeaways.",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string", description: "What to search for in memory." },
              },
              required: ["query"],
            },
          },
        },
        execute: async (args) => {
          const query = String(args.query ?? userText);
          const results = await recallMemories(query, { budget: "mid", maxTokens: 1200 });
          for (const item of results) {
            if (!memoriesUsed.some((m) => m.id === item.id)) {
              memoriesUsed.push(item);
            }
          }
          return {
            output: results,
            summary: `Recalled ${results.length} memories for "${query}"`,
          };
        },
      },
      {
        definition: {
          type: "function",
          function: {
            name: "save_memory",
            description:
              "Store a new goal, preference, lesson learned, or strategic advice in the creator's long-term Hindsight memory bank.",
            parameters: {
              type: "object",
              properties: {
                content: { type: "string", description: "Clear factual memory to retain." },
                context: { type: "string", description: "Short category/context label." },
              },
              required: ["content"],
            },
          },
        },
        execute: async (args) => {
          const content = String(args.content ?? "").trim();
          const context = String(args.context ?? "Chat advice").trim();
          await ensureMemoryBank();
          const res = await retainMemory(content, {
            context,
            tags: ["chat"],
            timestamp: new Date().toISOString(),
          });
          memoriesUsed.unshift({
            id: `retained-${Date.now()}`,
            text: content,
            context,
            factType: "experience",
            date: new Date().toISOString(),
          });
          return {
            output: res,
            summary: `Saved memory: "${content.slice(0, 60)}${content.length > 60 ? "..." : ""}"`,
          };
        },
      },
      {
        definition: {
          type: "function",
          function: {
            name: "log_experiment",
            description:
              "Log a new creator content experiment in Supabase (and retain it in Hindsight memory).",
            parameters: {
              type: "object",
              properties: {
                title: { type: "string" },
                hypothesis: { type: "string" },
                variable_tested: { type: "string" },
                status: { type: "string", enum: ["planned", "running", "completed"] },
              },
              required: ["title", "hypothesis", "variable_tested"],
            },
          },
        },
        execute: async (args) => {
          const title = String(args.title ?? "New Experiment").trim();
          const hypothesis = String(args.hypothesis ?? "").trim();
          const variable_tested = String(args.variable_tested ?? "format").trim();
          const status =
            args.status === "planned" || args.status === "completed"
              ? args.status
              : "running";

          const { data: created, error } = await supabase
            .from("experiments")
            .insert({
              creator_id: creator.id,
              title,
              hypothesis,
              variable_tested,
              start_date: new Date().toISOString().slice(0, 10),
              status,
            })
            .select("*")
            .single();

          if (error) {
            throw new Error(`Failed to log experiment: ${error.message}`);
          }

          try {
            await retainMemory(`Started experiment "${title}" (${status}): ${hypothesis}`, {
              context: "Experiment journal",
              tags: ["experiment", status],
              timestamp: new Date().toISOString(),
            });
          } catch {
            // Non-blocking
          }

          return {
            output: created,
            summary: `Logged experiment "${title}" (${status})`,
          };
        },
      },
    ];

    const systemPrompt =
      `You are Enora, the performance copilot for ${creator.display_name} (${creator.handle}), a ${creator.niche} creator with ${creator.followers_count.toLocaleString()} followers.\n` +
      `Use the provided tools whenever the user asks about metrics, best times, winning styles, fatigue, audience questions, past memories, or wants to save a goal/note or log an experiment.\n` +
      `Keep advice concrete, concise, and grounded in numbers (IST times, multipliers, retention %, and past experiment verdicts).\n\n` +
      `Recalled Hindsight Memories (${memoriesUsed.length}):\n` +
      (memoriesUsed.length > 0
        ? memoriesUsed.map((m, i) => `${i + 1}. ${m.text}`).join("\n")
        : "(No memories recalled for this turn)") +
      `\n\nRecent Experiments in Journal:\n` +
      (experiments.length > 0
        ? experiments
            .map(
              (e) =>
                `- ${e.title} [${e.status}${e.verdict ? ` / ${e.verdict}` : ""}]: ${e.result_summary ?? e.hypothesis}`
            )
            .join("\n")
        : "(None)");

    const { reply, toolCalls, modelUsed } = await runToolChat({
      system: systemPrompt,
      history: recentHistory,
      userMessage: userText,
      tools,
    });

    // 6. Persist assistant reply
    const { data: savedAssistant, error: assistantSaveErr } = await supabase
      .from("chat_messages")
      .insert({
        creator_id: creator.id,
        role: "assistant",
        content: reply,
        tool_calls: toolCalls,
      })
      .select("*")
      .single();

    if (assistantSaveErr || !savedAssistant) {
      throw new Error(
        `Failed to save assistant message: ${assistantSaveErr?.message ?? "unknown error"}`
      );
    }

    const response: ChatResponse = {
      assistantMessage: savedAssistant as ChatMessageRow,
      toolCalls,
      memoriesUsed,
      modelUsed,
      memoryWarning,
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to run chat";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
