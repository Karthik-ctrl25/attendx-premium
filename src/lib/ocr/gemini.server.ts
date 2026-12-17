/**
 * Google Gemini vision client (server-only).
 *
 * This is the single provider-specific transport for the OCR pipeline.
 * Prompts, schemas and JSON parsing live in the calling modules.
 */

const MODEL = "gemini-3.5-flash";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

/** Splits `data:<mime>;base64,<payload>` into a Gemini inlineData part. */
export function dataUrlToPart(dataUrl: string): GeminiPart {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.*)$/s);
  if (!match) throw new Error("That file could not be read. Please try another upload.");
  return { inlineData: { mimeType: match[1]!, data: match[2]! } };
}

/** Gemini's schema dialect rejects `additionalProperties`; strip it recursively. */
function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (schema && typeof schema === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
      if (key === "additionalProperties" || key === "strict") continue;
      out[key] = toGeminiSchema(value);
    }
    return out;
  }
  return schema;
}

/** Extracts a readable reason from a Gemini error body (never echoes the key). */
function reasonOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string; status?: string } };
    const message = parsed.error?.message ?? "";
    const status = parsed.error?.status ?? "";
    const text = [status, message].filter(Boolean).join(" — ");
    if (text) return text.replace(/key=[\w-]+/gi, "key=***").slice(0, 300);
  } catch {
    /* fall through to the raw body */
  }
  return body.replace(/key=[\w-]+/gi, "key=***").slice(0, 300);
}

/**
 * Runs one JSON-schema-constrained vision request and returns the raw JSON text.
 */
export async function generateJson(options: {
  systemPrompt: string;
  parts: GeminiPart[];
  schema: unknown;
  /** Higher budgets trade latency for accuracy; 0 disables thinking. */
  thinkingBudget?: number;
}): Promise<string> {
  // Read the private credential at request time from whichever env container the
  // deploy target exposes (Node `process.env`, or an edge/worker equivalent).
  const { readServerEnv } = await import("@/lib/server-env.server");
  const apiKey = readServerEnv("GEMINI_API_KEY");
  if (!apiKey)
    throw new Error(
      "AI is not configured for this project. Set GEMINI_API_KEY in the production environment and redeploy.",
    );

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: options.systemPrompt }] },
    contents: [{ role: "user", parts: options.parts }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: toGeminiSchema(options.schema),
      ...(options.thinkingBudget === undefined
        ? {}
        : { thinkingConfig: { thinkingBudget: options.thinkingBudget } }),
    },
  });

  // One bounded attempt, plus a single retry for transient upstream failures.
  // Without a timeout a stalled request leaves the uploader spinning forever.
  const attempt = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      return await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const RETRYABLE = new Set([500, 502, 503, 504]);
  let response: Response;
  try {
    response = await attempt();
    if (RETRYABLE.has(response.status)) response = await attempt();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError")
      throw new Error("Reading the screenshot took too long. Please try again.");
    try {
      response = await attempt();
    } catch {
      throw new Error("Could not reach the AI service. Check your connection and try again.");
    }
  }

  if (!response.ok) {
    const text = await response.text();
    if (response.status === 429 || response.status === 503)
      throw new Error("AI is busy right now. Please try again shortly.");
    // Surface the provider's actual reason instead of a blanket
    // "not configured" — the key can be present but restricted or unbilled.
    throw new Error(`Vision request failed [${response.status}]: ${reasonOf(text)}`);
  }

  const payload = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  };
  const text = (payload.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  return text || "{}";
}
