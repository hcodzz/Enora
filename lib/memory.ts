import { HindsightClient } from "@vectorize-io/hindsight-client";
import type { MemoryItem } from "./types";

export const DEFAULT_MEMORY_BANK_ID = "creator-demo";

export function getHindsightClient(): HindsightClient {
  if (typeof window !== "undefined") {
    throw new Error("Hindsight client must only be used on the server.");
  }

  const baseUrl = process.env.HINDSIGHT_URL?.trim();
  if (!baseUrl) {
    throw new Error("Missing HINDSIGHT_URL in environment.");
  }

  const apiKey = process.env.HINDSIGHT_API_KEY?.trim() || undefined;
  return new HindsightClient({ baseUrl, apiKey });
}

export async function ensureMemoryBank(
  bankId: string = DEFAULT_MEMORY_BANK_ID
): Promise<void> {
  const client = getHindsightClient();
  await client.createBank(bankId, {
    name: "Enora Creator Memory",
    reflectMission:
      "Remember the creator's goals, past content experiments, audience preferences, posting schedule lessons, and strategic advice for Ananya Rao (@hyderabad.rasoi).",
  });
}

export async function retainMemory(
  content: string,
  options?: {
    context?: string;
    tags?: string[];
    metadata?: Record<string, string>;
    timestamp?: Date | string;
  },
  bankId: string = DEFAULT_MEMORY_BANK_ID
) {
  const client = getHindsightClient();
  return client.retain(bankId, content, {
    context: options?.context,
    tags: options?.tags,
    metadata: options?.metadata,
    timestamp: options?.timestamp,
  });
}

export async function retainMemoriesBatch(
  items: Array<{
    content: string;
    context?: string;
    tags?: string[];
    metadata?: Record<string, string>;
    timestamp?: Date | string;
  }>,
  bankId: string = DEFAULT_MEMORY_BANK_ID
) {
  const client = getHindsightClient();
  return client.retainBatch(bankId, items);
}

export async function recallMemories(
  query: string,
  options?: { maxTokens?: number; budget?: "low" | "mid" | "high" },
  bankId: string = DEFAULT_MEMORY_BANK_ID
): Promise<MemoryItem[]> {
  const client = getHindsightClient();
  const response = await client.recall(bankId, query, {
    budget: options?.budget ?? "mid",
    maxTokens: options?.maxTokens ?? 1200,
  });

  return (response.results ?? []).map((item) => ({
    id: item.id,
    text: item.text,
    context: item.context ?? null,
    factType: item.type ?? null,
    date: item.occurred_start ?? item.mentioned_at ?? null,
    tags: item.tags ?? undefined,
  }));
}

export async function listAllMemories(
  limit = 50,
  bankId: string = DEFAULT_MEMORY_BANK_ID
): Promise<MemoryItem[]> {
  const client = getHindsightClient();
  const response = await client.listMemories(bankId, { limit });

  return (response.items ?? []).map((item) => ({
    id: item.id,
    text: item.text ?? "",
    context: item.context ?? null,
    factType: item.fact_type ?? null,
    date: item.date ?? null,
  }));
}
