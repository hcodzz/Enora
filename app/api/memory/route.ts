import { NextRequest, NextResponse } from "next/server";
import {
  DEFAULT_MEMORY_BANK_ID,
  ensureMemoryBank,
  listAllMemories,
  recallMemories,
  retainMemory,
} from "@/lib/memory";
import type { MemoryListResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim();

  try {
    const memories = q
      ? await recallMemories(q, { budget: "mid", maxTokens: 1500 }, DEFAULT_MEMORY_BANK_ID)
      : await listAllMemories(50, DEFAULT_MEMORY_BANK_ID);

    const response: MemoryListResponse = {
      bankId: DEFAULT_MEMORY_BANK_ID,
      memories,
    };
    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load Hindsight memories";
    const response: MemoryListResponse = {
      bankId: DEFAULT_MEMORY_BANK_ID,
      memories: [],
      warning: message,
    };
    return NextResponse.json(response);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      content?: string;
      context?: string;
      tags?: string[];
    };

    const content = body.content?.trim();
    if (!content) {
      return NextResponse.json({ error: "content is required" }, { status: 400 });
    }

    await ensureMemoryBank(DEFAULT_MEMORY_BANK_ID);
    const result = await retainMemory(
      content,
      {
        context: body.context?.trim() || "Creator note",
        tags: body.tags ?? ["manual-note"],
        timestamp: new Date().toISOString(),
      },
      DEFAULT_MEMORY_BANK_ID
    );

    return NextResponse.json({ success: true, bankId: DEFAULT_MEMORY_BANK_ID, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save memory";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
