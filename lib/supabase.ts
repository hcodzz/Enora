import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CreatorRow, PostMetricsRow, PostRow, PostTagRow, PostWithDetails } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AdminSupabaseClient = SupabaseClient<any, "public", any>;

export function getSupabaseAdmin(): AdminSupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("getSupabaseAdmin() must only be called on the server.");
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment."
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function getDemoCreator(supabase: AdminSupabaseClient): Promise<CreatorRow> {
  const { data, error } = await supabase
    .from("creators")
    .select("*")
    .order("created_at", { ascending: true })
    .limit(1)
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to load demo creator: ${error?.message ?? "No creator row found. Run npx tsx scripts/seed.ts."}`
    );
  }

  return data as CreatorRow;
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export async function fetchCreatorPostsWithDetails(
  supabase: AdminSupabaseClient,
  creatorId: string
): Promise<PostWithDetails[]> {
  const { data, error } = await supabase
    .from("posts")
    .select("*, post_metrics(*), post_tags(*)")
    .eq("creator_id", creatorId)
    .order("posted_at", { ascending: false });

  if (error) {
    throw new Error(`Failed to load posts: ${error.message}`);
  }

  const rows = (data ?? []) as Array<
    PostRow & {
      post_metrics: PostMetricsRow | PostMetricsRow[] | null;
      post_tags: PostTagRow | PostTagRow[] | null;
    }
  >;

  return rows
    .map((row) => {
      const metrics = unwrapSingle(row.post_metrics);
      const tags = unwrapSingle(row.post_tags);
      if (!metrics) return null;

      const { post_metrics: _pm, post_tags: _pt, ...postFields } = row;
      return {
        ...postFields,
        metrics,
        tags,
      } satisfies PostWithDetails;
    })
    .filter((item): item is PostWithDetails => item !== null);
}
