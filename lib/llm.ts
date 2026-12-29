import Groq from "groq-sdk";
import type {
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "groq-sdk/resources/chat/completions";
import type { ToolCallRecord } from "./types";

export const DEFAULT_GROQ_MODEL =
  process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile";

const FALLBACK_GROQ_MODELS = [
  "openai/gpt-oss-120b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-20b",
];

function getGroqClient(): Groq {
  if (typeof window !== "undefined") {
    throw new Error("Groq client must only be used on the server.");
  }
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("Missing GROQ_API_KEY in environment.");
  }
  return new Groq({ apiKey });
}

function isModelNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = (error as { status?: number }).status;
  const message = (error as { message?: string }).message ?? "";
  return status === 404 || message.includes("model_not_found");
}

async function createCompletionWithFallback(
  groq: Groq,
  params: Omit<ChatCompletionCreateParamsNonStreaming, "model">,
  preferredModel = DEFAULT_GROQ_MODEL
) {
  const candidates = Array.from(
    new Set([preferredModel, ...FALLBACK_GROQ_MODELS])
  );

  let lastError: unknown;
  for (const model of candidates) {
    try {
      const completion = await groq.chat.completions.create({
        ...params,
        model,
      });
      return { completion, modelUsed: model };
    } catch (error) {
      lastError = error;
      if (!isModelNotFoundError(error)) {
        throw error;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("All configured Groq models failed.");
}

export async function generateCompletion(options: {
  system: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}): Promise<{ text: string; modelUsed: string }> {
  const groq = getGroqClient();

  const { completion, modelUsed } = await createCompletionWithFallback(groq, {
    messages: [
      { role: "system", content: options.system },
      { role: "user", content: options.prompt },
    ],
    temperature: options.temperature ?? 0.3,
    max_tokens: options.maxTokens ?? 1200,
    ...(options.jsonMode ? { response_format: { type: "json_object" } } : {}),
  });

  const text = completion.choices[0]?.message?.content?.trim() ?? "";
  return { text, modelUsed };
}

export interface LlmToolHandler {
  definition: ChatCompletionTool & {
    function: NonNullable<ChatCompletionTool["function"]>;
  };
  execute: (args: Record<string, unknown>) => Promise<{
    output: unknown;
    summary: string;
  }>;
}

export async function runToolChat(options: {
  system: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  userMessage: string;
  tools: LlmToolHandler[];
  maxRounds?: number;
}): Promise<{
  reply: string;
  toolCalls: ToolCallRecord[];
  modelUsed: string;
}> {
  const groq = getGroqClient();
  const maxRounds = options.maxRounds ?? 4;
  const toolMap = new Map(
    options.tools.map((t) => [t.definition.function.name, t])
  );
  const definitions = options.tools.map((t) => t.definition);

  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: options.system },
    ...options.history.map((m) => ({
      role: m.role,
      content: m.content,
    })),
    { role: "user", content: options.userMessage },
  ];

  const executedTools: ToolCallRecord[] = [];
  let activeModel = DEFAULT_GROQ_MODEL;

  for (let round = 0; round < maxRounds; round++) {
    const { completion, modelUsed } = await createCompletionWithFallback(
      groq,
      {
        messages,
        tools: definitions.length > 0 ? definitions : undefined,
        tool_choice: definitions.length > 0 ? "auto" : undefined,
        temperature: 0.35,
        max_tokens: 1400,
      },
      activeModel
    );
    activeModel = modelUsed;

    const assistantMsg = completion.choices[0]?.message;
    if (!assistantMsg) {
      return {
        reply: "I couldn't generate a response right now. Please try again.",
        toolCalls: executedTools,
        modelUsed: activeModel,
      };
    }

    const calls = assistantMsg.tool_calls ?? [];
    if (calls.length === 0) {
      return {
        reply: assistantMsg.content?.trim() || "Done.",
        toolCalls: executedTools,
        modelUsed: activeModel,
      };
    }

    messages.push({
      role: "assistant",
      content: assistantMsg.content ?? null,
      tool_calls: calls,
    });

    for (const call of calls) {
      const fnName = call.function.name;
      const handler = toolMap.get(fnName);
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = call.function.arguments
          ? (JSON.parse(call.function.arguments) as Record<string, unknown>)
          : {};
      } catch {
        parsedArgs = {};
      }

      if (!handler) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ error: `Unknown tool: ${fnName}` }),
        });
        continue;
      }

      try {
        const result = await handler.execute(parsedArgs);
        executedTools.push({
          name: fnName,
          args: parsedArgs,
          resultSummary: result.summary,
        });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result.output),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Tool execution failed";
        executedTools.push({
          name: fnName,
          args: parsedArgs,
          resultSummary: `Error: ${msg}`,
        });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ error: msg }),
        });
      }
    }
  }

  // Final synthesis pass if maxRounds hit while still calling tools
  const { completion, modelUsed } = await createCompletionWithFallback(
    groq,
    {
      messages,
      temperature: 0.35,
      max_tokens: 1200,
    },
    activeModel
  );

  return {
    reply:
      completion.choices[0]?.message?.content?.trim() ||
      "I checked your data and saved the updates.",
    toolCalls: executedTools,
    modelUsed,
  };
}
