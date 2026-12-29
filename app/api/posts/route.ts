import { NextResponse } from "next/server";
import { engagementRate, getBaselines } from "@/lib/analytics";
import {
  fetchCreatorPostsWithDetails,
  getDemoCreator,
  getSupabaseAdmin,
} from "@/lib/supabase";
import type { PostListItem, PostsResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const creator = await getDemoCreator(supabase);
    const posts = await fetchCreatorPostsWithDetails(supabase, creator.id);

    const baseline = getBaselines(posts);

    const items: PostListItem[] = posts.map((post) => {
      const eng = engagementRate(post.metrics);
      const vsBaselineMultiplier =
        baseline.avgEngagementRate > 0
          ? Math.round((eng / baseline.avgEngagementRate) * 100) / 100
          : 1;

      return {
        ...post,
        engagementRate: Math.round(eng * 10000) / 10000,
        vsBaselineMultiplier,
      };
    });

    const response: PostsResponse = {
      creator,
      baseline,
      posts: items,
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load posts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
