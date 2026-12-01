import { loadCoreKnowledge, retrieveCoachKnowledge } from "@/lib/coach/knowledge";
import type { OfflineMemberFacts } from "@/lib/coach/member-facts";
import { offlineReply, type OfflineReplyOptions } from "@/lib/coach/offline";
import type { CoachRoute } from "@/lib/coach/router";
import {
  athleteReplySuffix,
  ensureRequiredSentences,
  isCasualMessage,
  questionUsesCorner,
} from "@/lib/coach/chat-facts";
import { coachSpeakingLine, coachingStyleVoice, isAiCoachId, resolveAiCoachByName } from "@/lib/coaches";
import { styleInstructions, STYLE_LIMITS } from "@/lib/coach/styles";
import { coachMethodology } from "@/lib/coach/methodology";
import { safetyPreamble } from "@/lib/coach/safety";
import type { FallbackReason } from "@/lib/coach/stream-types";
import { coachLaneLabel, coachTopicContext } from "@/lib/coach/topics";

export type { FallbackReason } from "@/lib/coach/stream-types";

export class StreamAbortError extends Error {
  constructor() {
    super("aborted");
    this.name = "StreamAbortError";
  }
}

/** Enough turns for a full camp chat (about eight questions) to stay in view. */
export const HISTORY_LIMIT = 16;
/** Trim long replies so the facts stay and the prompt does not balloon. */
export const HISTORY_CAP = 900;

export type CoachHistoryMessage = {
  role: "user" | "assistant";
  content: string;
  /** Stored on assistant rows. Not sent to the model. */
  authorCoachId?: string | null;
};

export type CoachCompletionResult = {
  offline: boolean;
  reason?: FallbackReason;
  fallbackText?: string;
};

export function openAiApiKey() {
  return process.env.OPENAI_API_KEY?.trim() ?? "";
}

export function openAiModel() {
  return process.env.COACH_MODEL?.trim() || "gpt-4.1-mini";
}

export function isOpenAiConfigured() {
  return Boolean(openAiApiKey());
}

export function coachLlmTimeoutMs() {
  const raw = Number(process.env.COACH_LLM_TIMEOUT_MS ?? "20000");
  return Number.isFinite(raw) && raw > 0 ? raw : 20000;
}

export function coachMaxTokens(route: CoachRoute) {
  return STYLE_LIMITS[route.primary].maxTokens;
}

export function buildOwnSummary(input: {
  userId: string;
  experienceLevel?: string;
  coachingTone?: string;
  topic?: string;
  art?: string;
  notepad?: boolean;
  localDay?: string;
}) {
  return [
    `Experience: ${input.experienceLevel || "unknown"}.`,
    input.coachingTone ? `Preferred coaching tone: ${input.coachingTone}.` : "",
    coachLaneLabel(input.topic, input.art)
      ? `Selected topic: ${coachLaneLabel(input.topic, input.art)}.`
      : "",
    input.localDay ?? "",
    `Only this user id ${input.userId} may be discussed.`,
    input.notepad ? "This is a Train notepad question on one exercise. Stay practical." : "",
    "Do not invent a medical or calorie plan from any stored weight.",
    "Do not invent SVG-produced videos.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function buildCoachSystemPrompt(input: {
  topic?: string;
  art?: string;
  route: CoachRoute;
  ownSummary: string;
  planContext?: string;
  coachingStyle?: string;
  coachName?: string;
  message?: string;
  experienceLevel?: string;
  memberProfile?: string;
  history?: Array<{ role: string; content: string }>;
}) {
  const wantsPlan =
    input.route.primary === "programming" || input.route.secondary.includes("programming");
  const planBlock = !wantsPlan
    ? ""
    : input.planContext?.trim()
      ? `Member plan (this member only):\n${input.planContext.trim()}`
      : "No plan data available. Don't invent numbers.";
  const notes = retrieveCoachKnowledge({
    primary: input.route.primary,
    secondary: input.route.secondary,
    art: input.art,
    message: input.message,
    level: input.experienceLevel,
  });
  return [
    safetyPreamble(),
    coachTopicContext(input.topic, input.art),
    styleInstructions(input.route, {
      topic: input.topic,
      art: input.art,
      casual: isCasualMessage(input.message ?? ""),
    }),
    coachingStyleVoice(input.coachingStyle, input.coachName, {
      corner: questionUsesCorner(input.message ?? ""),
      plain: isCasualMessage(input.message ?? ""),
    }),
    coachMethodology(),
    "Core coaching guide (always on):",
    loadCoreKnowledge(),
    notes ? `Retrieved notes (use these when they apply and cite the file name):\n${notes}` : "",
    "Member context (current user only):",
    input.ownSummary,
    input.memberProfile?.trim() || "",
    planBlock,
    "Athlete facts for this turn, when any exist, are private background on the latest user message. Use them silently. Never list or restate them.",
    coachSpeakingLine(input.coachName, input.message, {
      corner: questionUsesCorner(input.message ?? ""),
      plain: isCasualMessage(input.message ?? ""),
    }),
  ]
    .filter(Boolean)
    .join("\n\n");
}

const OMITTED_REPLY =
  "Earlier coach reply omitted. Use the member's facts and answer again. Do not reuse that wording.";

function sameQuestion(left: string, right: string) {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const a = normalize(left);
  const b = normalize(right);
  return a.length > 12 && a === b;
}

/**
 * Messages actually posted to the model.
 * A previous coach's full answer, or the answer to this same question,
 * is not sent back. That replay was coming out word for word on a persona switch.
 */
export function coachCompletionMessages(input: {
  system: string;
  history: CoachHistoryMessage[];
  message: string;
  coachName?: string | null;
  /** Full-chat facts and the follow-up rule. Appended to the latest user message. */
  athleteSuffix?: string;
}) {
  const current = resolveAiCoachByName(input.coachName).id;
  const history = input.history.map((row, index, all) => {
    if (row.role !== "assistant") return { role: row.role, content: row.content };
    const author = row.authorCoachId?.trim().toLowerCase();
    const otherCoach = Boolean(author && isAiCoachId(author) && author !== current);
    const previousUser = [...all.slice(0, index)].reverse().find((item) => item.role === "user");
    const repeat = Boolean(previousUser && sameQuestion(previousUser.content, input.message));
    if (otherCoach || repeat) return { role: "assistant" as const, content: OMITTED_REPLY };
    return { role: "assistant" as const, content: row.content };
  });
  const suffix = input.athleteSuffix?.trim();
  const user = suffix ? `${input.message.trim()}\n\n${suffix}` : input.message;
  return [
    { role: "system" as const, content: input.system },
    ...history,
    { role: "user" as const, content: user },
  ];
}

/** JSON body for the chat completion. No seed. Temperature stays off zero so coaches can differ. */
export function coachCompletionBody(input: {
  system: string;
  history: CoachHistoryMessage[];
  message: string;
  coachName?: string | null;
  maxTokens: number;
  athleteSuffix?: string;
}) {
  return {
    model: openAiModel(),
    temperature: 0.4,
    max_tokens: input.maxTokens,
    stream: true as const,
    messages: coachCompletionMessages(input),
  };
}

export function coachPayloadDebug(input: {
  coachName?: string | null;
  system: string;
  history: CoachHistoryMessage[];
  message: string;
  maxTokens: number;
  athleteSuffix?: string;
}) {
  const body = coachCompletionBody(input);
  const system = body.messages[0]?.content ?? "";
  const latest = body.messages.at(-1)?.content ?? "";
  const replaced = body.messages.filter(
    (row) => row.role === "assistant" && row.content === OMITTED_REPLY,
  ).length;
  return {
    model: body.model,
    temperature: body.temperature,
    seed: null,
    maxTokens: body.max_tokens,
    coachName: resolveAiCoachByName(input.coachName).name,
    systemHasPersona: system.includes("Speaking now as"),
    systemHasFacts: system.includes("Athlete context for this reply"),
    lastUserHasFacts: latest.includes("use silently"),
    systemHasMethods: system.includes("Answer methods"),
    historyCount: input.history.length,
    historyRoles: input.history.map((row) => row.role),
    replacedOtherCoachCount: replaced,
  };
}

export function coachThreadHistory(
  messages: Array<{ role: string; content: string; refused?: boolean; coachId?: string | null }>,
): CoachHistoryMessage[] {
  const usable = messages.filter((row) => {
    if (row.refused) return false;
    if (row.role !== "user" && row.role !== "assistant") return false;
    return row.content.trim().length > 0;
  });
  return usable.slice(-HISTORY_LIMIT).map((row) => ({
    role: row.role as "user" | "assistant",
    content: row.content.slice(0, HISTORY_CAP),
    ...(row.role === "assistant" && row.coachId ? { authorCoachId: row.coachId } : {}),
  }));
}

function logFallback(input: {
  reason: FallbackReason;
  status?: number;
  userId?: string;
}) {
  console.warn("[coach] live model unavailable", {
    reason: input.reason,
    status: input.status,
    model: openAiModel(),
    ...(input.userId ? { userId: input.userId } : {}),
  });
}

function reasonForStatus(status: number): FallbackReason {
  if (status === 401) return "http_401";
  if (status === 403) return "http_403";
  if (status === 404) return "http_404";
  if (status === 429) return "http_429";
  if (status >= 500) return "http_5xx";
  return "http_4xx";
}

function isAbortError(error: unknown) {
  return (
    error instanceof Error && (error.name === "AbortError" || error.name === "StreamAbortError")
  );
}

/**
 * One OpenAI streaming client. Question type never skips this call.
 * A missing key, a non-2xx status, a timeout, or a network error is logged
 * once (status and reason only) and then the built-in answer is returned.
 */
export async function* streamCoachCompletion(input: {
  system: string;
  history: CoachHistoryMessage[];
  message: string;
  signal?: AbortSignal;
  maxTokens: number;
  userId?: string;
  experienceLevel?: string;
  coachingTone?: string;
  topic?: string;
  art?: string;
  coachName?: string;
  coachingStyle?: string;
  memberFacts?: OfflineMemberFacts | null;
  now?: Date;
  notepad?: boolean;
  /** Full-thread facts. When set, this is used instead of the windowed history. */
  priorMessages?: Array<{ role: string; content: string }>;
  savedSparringDays?: string[];
}): AsyncGenerator<string, CoachCompletionResult> {
  const offlineOptions: OfflineReplyOptions = {
    coachName: input.coachName,
    coachingStyle: input.coachingStyle,
    facts: input.memberFacts,
    now: input.now,
  };
  const fallbackText = () =>
    offlineReply(
      input.message,
      input.experienceLevel || "beginner",
      input.coachingTone,
      input.topic,
      input.art,
      offlineOptions,
    );

  const fail = (reason: FallbackReason, status?: number): CoachCompletionResult => {
    logFallback({ reason, status, userId: input.userId });
    return { offline: true, reason, fallbackText: fallbackText() };
  };

  const key = openAiApiKey();
  if (!key) {
    return fail("no_key");
  }

  const timeoutMs = coachLlmTimeoutMs();
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
  const signal = input.signal
    ? AbortSignal.any([input.signal, timeoutController.signal])
    : timeoutController.signal;

  let response: Response | null = null;
  try {
    const athleteSuffix = athleteReplySuffix({
      prior: input.priorMessages ?? input.history,
      message: input.message,
      askQuestion: !input.notepad,
      savedSparringDays: input.savedSparringDays,
    });
    const completion = coachCompletionBody({
      system: input.system,
      history: input.history,
      message: input.message,
      coachName: input.coachName,
      maxTokens: input.maxTokens,
      athleteSuffix,
    });
    if (process.env.VERCEL_ENV === "preview" || process.env.COACH_LOG_PAYLOAD === "1") {
      console.info(
        "[coach] completion payload",
        coachPayloadDebug({
          coachName: input.coachName,
          system: input.system,
          history: input.history,
          message: input.message,
          maxTokens: input.maxTokens,
          athleteSuffix,
        }),
      );
    }
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(completion),
      signal,
    });
  } catch (error) {
    clearTimeout(timer);
    if (input.signal?.aborted) throw new StreamAbortError();
    if (timeoutController.signal.aborted) return fail("timeout");
    if (isAbortError(error) && input.signal?.aborted) throw new StreamAbortError();
    return fail("network");
  }

  clearTimeout(timer);

  if (!response.ok) {
    return fail(reasonForStatus(response.status), response.status);
  }
  if (!response.body) {
    return fail("empty");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let yielded = "";
  try {
    while (true) {
      if (input.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw new StreamAbortError();
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") {
          if (!yielded.trim()) return fail("empty");
          return { offline: false };
        }
        try {
          const payload = JSON.parse(data) as {
            choices?: { delta?: { content?: string } }[];
          };
          const delta = payload.choices?.[0]?.delta?.content;
          if (delta) {
            yielded += delta;
            yield delta;
          }
        } catch {
          // skip a broken SSE line
        }
      }
    }
  } catch (error) {
    if (error instanceof StreamAbortError || input.signal?.aborted) {
      throw new StreamAbortError();
    }
    if (!yielded.trim()) return fail("network");
    throw error;
  }

  if (!yielded.trim()) return fail("empty");
  return { offline: false };
}

export async function collectCoachCompletion(
  input: Parameters<typeof streamCoachCompletion>[0],
): Promise<{ content: string; offline: boolean; reason?: FallbackReason }> {
  const generator = streamCoachCompletion(input);
  let live = "";
  let next = await generator.next();
  while (!next.done) {
    live += next.value;
    next = await generator.next();
  }
  const result = next.value ?? { offline: true, reason: "empty" as const, fallbackText: "" };
  const raw = result.offline ? (result.fallbackText || live).trim() : live.trim();
  return {
    content: ensureRequiredSentences({
      message: input.message,
      prior: input.priorMessages ?? input.history,
      content: raw,
    }),
    offline: result.offline,
    reason: result.reason,
  };
}

/**
 * One non-streaming completion for short spoken scripts.
 * A missing key or any failure returns null so the caller can use its template.
 */
export async function completeCoachText(input: {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
}): Promise<string | null> {
  const key = openAiApiKey();
  if (!key) return null;
  const timeoutMs = coachLlmTimeoutMs();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: openAiModel(),
        temperature: input.temperature ?? 0.4,
        max_tokens: input.maxTokens ?? 320,
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      console.warn("[coach] summary model unavailable", { status: response.status });
      return null;
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = payload.choices?.[0]?.message?.content?.trim() ?? "";
    return text || null;
  } catch (error) {
    console.warn("[coach] summary model unavailable", {
      reason: error instanceof Error ? error.name : "network",
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
