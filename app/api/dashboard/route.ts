import { NextRequest, NextResponse } from "next/server";
import {
  buildHeatmap,
  detectFatigue,
  getBaselines,
  styleRollup,
  summarize,
} from "@/lib/analytics";
import {
  fetchCreatorPostsWithDetails,
  getDemoCreator,
  getSupabaseAdmin,
} from "@/lib/supabase";
import type { DashboardResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const daysParam = request.nextUrl.searchParams.get("days");
    const days = daysParam === "7" ? 7 : 30;

    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);
    const posts = await fetchCreatorPostsWithDetails(supabase, creator.id);

    const baseline = getBaselines(posts);
    const summary = summarize(posts, days);
    const { heatmap, topSlots } = buildHeatmap(posts);
    const styles = styleRollup(posts);
    const fatigue = detectFatigue(posts);

    const response: DashboardResponse = {
      creator,
      baseline,
      summary,
      heatmap,
      topSlots,
      styles,
      fatigue,
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load dashboard";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
