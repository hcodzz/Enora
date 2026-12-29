import { NextRequest, NextResponse } from "next/server";
import { retainMemory } from "@/lib/memory";
import { getDemoCreator, getSupabaseAdmin } from "@/lib/supabase";
import type { ExperimentRow, ExperimentsResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);

    const { data, error } = await supabase
      .from("experiments")
      .select("*")
      .eq("creator_id", creator.id)
      .order("start_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to load experiments: ${error.message}`);
    }

    const response: ExperimentsResponse = {
      creator,
      experiments: (data ?? []) as ExperimentRow[],
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load experiments";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      title?: string;
      hypothesis?: string;
      variable_tested?: string;
      start_date?: string;
      status?: "planned" | "running" | "completed";
      result_summary?: string;
      verdict?: "confirmed" | "rejected" | "inconclusive";
    };

    const title = body.title?.trim();
    const hypothesis = body.hypothesis?.trim();
    const variableTested = body.variable_tested?.trim() || "content_format";

    if (!title || !hypothesis) {
      return NextResponse.json(
        { error: "title and hypothesis are required" },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);

    const row = {
      creator_id: creator.id,
      title,
      hypothesis,
      variable_tested: variableTested,
      start_date: body.start_date || new Date().toISOString().slice(0, 10),
      end_date: body.status === "completed" ? new Date().toISOString().slice(0, 10) : null,
      status: body.status ?? "running",
      result_summary: body.result_summary?.trim() || null,
      verdict: body.verdict ?? null,
    };

    const { data, error } = await supabase
      .from("experiments")
      .insert(row)
      .select("*")
      .single();

    if (error) {
      throw new Error(`Failed to create experiment: ${error.message}`);
    }

    // Best-effort retain in Hindsight so future chat remembers the experiment
    try {
      await retainMemory(
        `Experiment "${title}" (${row.status}): Hypothesis — ${hypothesis}.` +
          (row.result_summary ? ` Result: ${row.result_summary} (verdict: ${row.verdict ?? "pending"}).` : ""),
        {
          context: "Experiment journal",
          tags: ["experiment", row.status],
          timestamp: new Date().toISOString(),
        }
      );
    } catch {
      // Non-blocking if Hindsight is unavailable
    }

    return NextResponse.json({ experiment: data as ExperimentRow }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create experiment";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      id?: string;
      status?: "planned" | "running" | "completed";
      end_date?: string | null;
      result_summary?: string | null;
      verdict?: "confirmed" | "rejected" | "inconclusive" | null;
    };

    const id = body.id?.trim();
    if (!id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }

    const updates: Record<string, unknown> = {};
    if (body.status) updates.status = body.status;
    if (body.end_date !== undefined) updates.end_date = body.end_date;
    if (body.result_summary !== undefined) updates.result_summary = body.result_summary;
    if (body.verdict !== undefined) updates.verdict = body.verdict;
    if (body.status === "completed" && body.end_date === undefined) {
      updates.end_date = new Date().toISOString().slice(0, 10);
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("experiments")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      throw new Error(`Failed to update experiment: ${error.message}`);
    }

    const exp = data as ExperimentRow;
    if (exp.result_summary || exp.verdict) {
      try {
        await retainMemory(
          `Experiment updated "${exp.title}" (${exp.status}, verdict: ${exp.verdict ?? "pending"}): ${exp.result_summary ?? exp.hypothesis}`,
          {
            context: "Experiment outcome",
            tags: ["experiment", exp.verdict ?? exp.status],
            timestamp: new Date().toISOString(),
          }
        );
      } catch {
        // Non-blocking if Hindsight is unavailable
      }
    }

    return NextResponse.json({ experiment: exp });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update experiment";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
