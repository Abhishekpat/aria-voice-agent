// Talks to the language model. Sarvam and Gemini both accept the OpenAI chat format,
// so one function serves both and switching to the backup is just a different URL.
import { config } from "../config.ts";

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface Provider {
  name: string;
  url: string;
  key: string;
  model: string;
  extra: Record<string, unknown>;
}

export function providers(): Provider[] {
  return [
    {
      name: "Sarvam", url: "https://api.sarvam.ai/v2/chat/completions", key: config.sarvamKey,
      model: "sarvam-105b-conversations", extra: {},
    },
    {
      name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: config.geminiKey,
      model: "gemini-3.5-flash-lite", extra: { reasoning_effort: "minimal" },
    },
  ].filter((provider) => provider.key);
}

export type ChatEvent = { type: "text"; text: string } | { type: "tool_calls"; calls: ToolCall[] };

interface ChatRequest {
  messages: ChatMessage[];
  tools?: readonly unknown[];
  temperature?: number;
  signal?: AbortSignal;
  /** Told when the first choice failed and the backup is answering. */
  onBackup?: (failed: string, using: string, error: Error) => void;
}

const FIRST_TOKEN_TIMEOUT_MS = 4000;

/** Streams a reply. If a provider fails before saying anything, the next one is tried. */
export async function* streamChat(request: ChatRequest, chain = providers()): AsyncGenerator<ChatEvent> {
  let lastError = new Error("No language model key is configured");
  for (const [i, provider] of chain.entries()) {
    let started = false;
    try {
      for await (const event of streamFrom(provider, request)) {
        started = true;
        yield event;
      }
      return;
    } catch (error) {
      request.signal?.throwIfAborted();
      lastError = error instanceof Error ? error : new Error(String(error));
      // Half a sentence is already spoken, so a second model must not start over.
      if (started) throw lastError;
      const next = chain[i + 1];
      if (next) request.onBackup?.(provider.name, next.name, lastError);
    }
  }
  throw lastError;
}

async function* streamFrom(provider: Provider, request: ChatRequest): AsyncGenerator<ChatEvent> {
  const slow = new AbortController();
  const timer = setTimeout(() => slow.abort(new Error(`${provider.name} did not answer in time`)), FIRST_TOKEN_TIMEOUT_MS);
  try {
    const response = await fetch(provider.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${provider.key}` },
      body: JSON.stringify({
        model: provider.model, messages: request.messages, stream: true,
        temperature: request.temperature ?? 0.2, ...provider.extra,
        ...(request.tools && { tools: request.tools, tool_choice: "auto" }),
      }),
      signal: AbortSignal.any([slow.signal, ...(request.signal ? [request.signal] : [])]),
    });
    if (!response.ok || !response.body) {
      throw new Error(`${provider.name} answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }

    const calls: ToolCall[] = [];
    for await (const data of serverSentEvents(response.body)) {
      const delta = (JSON.parse(data) as StreamChunk).choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content || delta.tool_calls) clearTimeout(timer);
      if (delta.content) yield { type: "text", text: delta.content };
      for (const part of delta.tool_calls ?? []) {
        const call = (calls[part.index ?? 0] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (part.id) call.id = part.id;
        call.function.name += part.function?.name ?? "";
        call.function.arguments += part.function?.arguments ?? "";
      }
    }
    const complete = calls.filter((call) => call?.function.name);
    for (const [i, call] of complete.entries()) call.id ||= `call_${Date.now()}_${i}`;
    if (complete.length > 0) yield { type: "tool_calls", calls: complete };
  } finally {
    clearTimeout(timer);
  }
}

interface StreamChunk {
  choices?: { delta?: {
    content?: string | null;
    tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
  } }[];
}

export async function* serverSentEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      if (data) yield data;
    }
  }
}

/** One complete JSON answer, used after the call for the record and the score. */
export async function askForJson(messages: ChatMessage[], signal?: AbortSignal): Promise<Record<string, unknown>> {
  let lastError: unknown;
  // A model sometimes returns text that is not JSON. Try each provider before giving up.
  for (const provider of providers()) {
    try {
      let text = "";
      for await (const event of streamChat({ messages, temperature: 0, ...(signal && { signal }) }, [provider])) {
        if (event.type === "text") text += event.text;
      }
      return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("No language model key is configured");
}
