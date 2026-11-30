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

export function isWeekPlanQuestion(message: string) {
  return /\b(this week|what should i train)\b/i.test(message);
}

/** The current message, not an earlier turn that mentioned a cut. */
export function isWeightCutQuestion(message: string) {
  return /\b(weight cut|cut(?:ting)? weight|make weight|making weight|weigh-?in|how should i cut|how do i cut)\b/i.test(
    message,
  );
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
      facts.injury = /lower back/i.test(text) ? "short-term lower back tweak" : clip(text);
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
  const lines = [facts.injury, facts.fight, facts.sparring, facts.weight].filter(Boolean);
  const blocks: string[] = [];
  if (lines.length) {
    blocks.push(
      [
        "Private background (use silently; never list or restate these facts).",
        lines.join(". ") + ".",
        "Mention a fact only where it changes the advice, woven into the answer.",
      ].join("\n"),
    );
  }
  const sparCount = facts.sparring?.match(/^(\d+)/)?.[1];
  const weeks = facts.fight?.match(/^(\d+)/)?.[1];
  const rules: string[] = [];
  if (sparCount && (isPlanQuestion(input.message) || isWeekPlanQuestion(input.message))) {
    rules.push(
      `Sparring is exactly ${sparCount} sessions every week, on specific days spread across the week, not only weekends.`,
    );
  }
  if (weeks && (isPlanQuestion(input.message) || isWeekPlanQuestion(input.message))) {
    rules.push(`The fight is ${weeks} weeks out. Use ${weeks}, not ${Number(weeks) - 1}.`);
  }
  if (facts.injury?.includes("lower back") && (isPlanQuestion(input.message) || /\b(hinge|deadlift|squat|lift|strength|camp|train)\b/i.test(input.message))) {
    rules.push(
      "This week, hold heavy hinges and trap bar deadlifts. Then return to load: week 1 modified, reintroduce loaded or power work once pain-free, and ask how the back feels. Do not make the whole camp bodyweight.",
    );
  }
  if (isWeekPlanQuestion(input.message)) {
    const place = sparCount
      ? `Place exactly ${sparCount} sparring sessions on named days.`
      : "Include the sparring days they have stated.";
    rules.push(
      `Write Mon through Sun. Each day is already one slot: lift, conditioning, sparring, or recovery. ${place}`,
    );
  }
  if (lines.length && isPlanQuestion(input.message)) {
    rules.push("The logged week is reference only.");
  }
  if (rules.length) blocks.push(rules.join(" "));
  if (isWeightCutQuestion(input.message)) {
    const priorText = (input.prior ?? [])
      .filter((row) => row.role === "user")
      .map((row) => row.content)
      .join(" ");
    const pace = weightCutPaceFromText(`${input.message} ${priorText}`);
    if (pace && pace.perWeek > 2) {
      blocks.push(`Include this sentence unchanged: ${aggressiveCutSentence(pace.gap, pace.weeks)}`);
    }
  }
  const rounds = `${input.message} ${(input.prior ?? []).map((row) => row.content).join(" ")}`;
  if (/\b3\s*x\s*5|5[- ]?min|5:00\b/i.test(rounds) && /\b(drill|gas|condition|bag|round)\b/i.test(input.message)) {
    blocks.push("Use 5:00 rounds for drills and bag work. Themed focus, not rep counts, and not 1:00 hard / 2:00 easy.");
  }
  if (input.askQuestion !== false && needsFollowUpQuestion(input.message)) {
    blocks.push(
      "End with exactly one specific question about this reply.",
    );
  }
  return blocks.join("\n\n");
}
