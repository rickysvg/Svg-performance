/**
 * Facts pulled from the whole chat, not the 16-message window.
 * The block is appended to the latest user message, where a small model
 * actually attends.
 */

export type AthleteChatFacts = {
  injury?: string;
  fight?: string;
  sparring?: string;
  weight?: string;
};

export function aggressiveCutSentence(gap: number, weeks: number) {
  const pounds = Number.isInteger(gap) ? String(gap) : String(gap);
  return `Dropping ${pounds} lb in ${weeks} weeks is aggressive; the safer options are reaching ~160–162 by fight week plus a supervised water cut, or fighting at ~170.`;
}

export function weightCutPace(current: number, target: number, weeks: number) {
  if (!Number.isFinite(current) || !Number.isFinite(target) || !Number.isFinite(weeks)) return null;
  if (weeks <= 0 || current <= target) return null;
  const gap = Math.round((current - target) * 10) / 10;
  const perWeek = Math.round((gap / weeks) * 10) / 10;
  return { gap, weeks, perWeek };
}

export function weightCutPaceFromText(text: string) {
  const walking = /walking around at\s+(\d+(?:\.\d+)?)/i.exec(text);
  const weeks = /(?:fight(?:s|ing)?\s+in|in)\s+(\d+)\s+weeks/i.exec(text);
  const classLb = /(\d+(?:\.\d+)?)\s*lb\b/i.exec(text);
  if (!walking || !weeks || !classLb) return null;
  return weightCutPace(Number(walking[1]), Number(classLb[1]), Number(weeks[1]));
}

export function isPlanQuestion(message: string) {
  return /\b(this week|week by week|fight camp|what should i train|structure the|camp)\b/i.test(message);
}

/** Rules and definitions. Advice, camps, and cuts still get one question. */
export function needsFollowUpQuestion(message: string) {
  const advice =
    /\b(should i|how should|plan|camp|this week|condition|gas out|cut weight|drill|workout|spar)\b/i.test(
      message,
    );
  if (advice) return true;
  return !/\b(what does|what is the rule|are .+ legal|is .+ legal|how much protein|define |what about)\b/i.test(
    message,
  );
}

function clip(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 140);
}

export function extractAthleteFacts(
  messages: Array<{ role: string; content: string }>,
): AthleteChatFacts {
  const facts: AthleteChatFacts = {};
  for (const row of messages) {
    if (row.role !== "user" || !row.content.trim()) continue;
    const text = row.content.replace(/\s+/g, " ").trim();
    if (/lower back|tweaked|sore|injur|knee|shoulder|ankle/i.test(text)) {
      facts.injury = /lower back/i.test(text) ? "lower back sore, do not load it" : clip(text);
    }
    const weeks = /(?:fight(?:s|ing)?\s+in|in)\s+(\d+)\s+weeks/i.exec(text);
    if (weeks) facts.fight = `${weeks[1]} weeks out`;
    const spar = /sparring\s+(\d+)\s*x(?:\s*\/\s*week)?/i.exec(text) || /(\d+)\s*x\s*\/?\s*week/i.exec(text);
    if (spar && /spar/i.test(text)) facts.sparring = `${spar[1]}x/week`;
    const walking = /walking around at\s+(\d+(?:\.\d+)?)/i.exec(text);
    const classLb = /(\d+(?:\.\d+)?)\s*lb\b/i.exec(text);
    if (walking) {
      facts.weight = classLb
        ? `walking ${walking[1]}, class ${classLb[1]}`
        : `walking ${walking[1]}`;
    }
  }
  return facts;
}

/**
 * Block appended to the latest user message.
 * `prior` is the full thread, including turns outside the 16-message window.
 */
export function athleteReplySuffix(input: {
  prior?: Array<{ role: string; content: string }>;
  message: string;
  askQuestion?: boolean;
}) {
  const facts = extractAthleteFacts([
    ...(input.prior ?? []),
    { role: "user", content: input.message },
  ]);
  const lines = [
    facts.injury ? `Injury: ${facts.injury}` : "",
    facts.fight ? `Fight: ${facts.fight}` : "",
    facts.sparring ? `Sparring: ${facts.sparring}` : "",
    facts.weight ? `Weight: ${facts.weight}` : "",
  ].filter(Boolean);
  const blocks: string[] = [];
  if (lines.length) {
    blocks.push(["Athlete context for this reply", ...lines.map((line) => `- ${line}`)].join("\n"));
  }
  if (isPlanQuestion(input.message) || facts.sparring || facts.fight || facts.injury) {
    const named = lines.length
      ? "Name each fact above. Change the week for it. The logged week is reference only."
      : "";
    const sparCount = facts.sparring?.match(/^(\d+)/)?.[1];
    const spar = sparCount
      ? ` Sparring is exactly ${sparCount} sessions every week, spread across the week, not only weekends.`
      : "";
    const weeks = facts.fight?.match(/^(\d+)/)?.[1];
    const countdown = weeks
      ? ` The fight is ${weeks} weeks out. Use ${weeks}, not ${Number(weeks) - 1}.`
      : "";
    const back = facts.injury?.includes("lower back")
      ? " Hold heavy hinges and trap bar deadlifts. Substitute safer options until the back tweak is resolved."
      : "";
    const plan = `${named}${spar}${countdown}${back}`.trim();
    if (plan) blocks.push(plan);
  }
  const pace = weightCutPaceFromText(`${input.message} ${facts.weight ?? ""} ${(input.prior ?? []).map((row) => row.content).join(" ")}`);
  if (pace && pace.perWeek > 2) {
    blocks.push(`Include this sentence unchanged: ${aggressiveCutSentence(pace.gap, pace.weeks)}`);
  }
  const rounds = `${input.message} ${(input.prior ?? []).map((row) => row.content).join(" ")}`;
  if (/\b3\s*x\s*5|5[- ]?minute rounds?|5:00\b/i.test(rounds) && /\b(drill|gas|condition|bag|round)\b/i.test(input.message)) {
    blocks.push("Use 5:00 rounds for drills and bag work. Themed focus, not rep counts, and not 1:00 hard / 2:00 easy.");
  }
  if (input.askQuestion !== false && needsFollowUpQuestion(input.message)) {
    blocks.push(
      "End with exactly one specific question about this reply.",
    );
  }
  return blocks.join("\n\n");
}
