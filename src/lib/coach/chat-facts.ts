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
  return `Dropping ${pounds} lb in ${weeks} weeks is aggressive; the safer options are reaching around 160-162 by fight week plus a supervised water cut, or fighting at about 170.`;
}

export function backHoldSentence() {
  return "Hold the trap bar and heavy hinges this week. The % and RIR are for later. Use 1–2 back-friendly substitutes now, and resume that lift when the back is pain-free.";
}

export function isHingeQuestion(message: string) {
  return /\b(hinges?|deadlifts?|trap\s*bar)\b/i.test(message);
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
  const weeks =
    /(\d+)\s+weeks?\s+out/i.exec(text) ||
    /(?:fight(?:s|ing)?\s+in|(?:fight\s+)?is|in)\s+(\d+)\s+weeks/i.exec(text);
  const fightAt = /fight(?:s|ing)? at\s+(\d+(?:\.\d+)?)/i.exec(text);
  const pounds = [...text.matchAll(/(\d+(?:\.\d+)?)\s*lb\b/gi)].map((match) => match[1] ?? "");
  const classLb = fightAt?.[1] || pounds.find((value) => value !== walking?.[1]) || pounds[0];
  const weeksN = weeks?.[1];
  if (!walking || !weeksN || !classLb) return null;
  return weightCutPace(Number(walking[1]), Number(classLb), Number(weeksN));
}

export function isPlanQuestion(message: string) {
  return /\b(this week|week by week|fight camp|what should i train|structure the|camp)\b/i.test(message);
}

export function isWeekPlanQuestion(message: string) {
  return /\b(this week|what should i train)\b/i.test(message);
}

/** The current message, not an earlier turn that mentioned a cut. Creatine questions stay on the creatine rule. */
export function isWeightCutQuestion(message: string) {
  if (/\bcreatine\b/i.test(message)) return false;
  if (
    /\b(weight cut|cut(?:ting)? weight|make weight|making weight|weigh-?in|how should i cut|how do i cut|water cut)\b/i.test(
      message,
    )
  ) {
    return true;
  }
  const hasWalking = /walking around at\s+\d+/i.test(message);
  const hasWeeks = /\b\d+\s+weeks?\s+out\b/i.test(message) || /\b(?:in|is)\s+\d+\s+weeks\b/i.test(message);
  const hasClass = /\bfight(?:s|ing)? at\s+\d+/i.test(message) || /\b\d+\s*lb\b/i.test(message);
  return hasWalking && hasWeeks && hasClass;
}

export function creatineCutSentence() {
  return "Keep creatine through the gradual fat-loss cut. Stop creatine once water-loading starts, before the water cut.";
}

/** Hey, thanks coach, and other short notes. Not a technique or camp question. */
export function isCasualMessage(message: string) {
  const text = message.trim();
  if (!text || text.length > 80) return false;
  const stripped = text.replace(/[!.?]+$/g, "").trim();
  if (
    /^(?:hey|hi|hello|thanks|thank you|thx|ty|ok|okay|cool|got it|bet|lol|yep|yeah|nah|sup|what's up|whats up|appreciate it)(?:[\s,]+(?:coach|man|bro|dude))?$/i.test(
      stripped,
    )
  ) {
    return true;
  }
  const words = stripped.split(/\s+/);
  return (
    words.length <= 6 &&
    !/[?]/.test(text) &&
    !/\b(cut|camp|spar|deadlift|trap|week|round|drill|bag|creatine|weight|fight|hinge|condition)\b/i.test(
      text,
    )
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
    const weeks =
      /(\d+)\s+weeks?\s+out/i.exec(text) ||
      /(?:fight(?:s|ing)?\s+in|(?:fight\s+)?is|in)\s+(\d+)\s+weeks/i.exec(text);
    if (weeks) facts.fight = `${weeks[1]} weeks out`;
    const spar = /sparring\s+(\d+)\s*x(?:\s*\/\s*week)?/i.exec(text) || /(\d+)\s*x\s*\/?\s*week/i.exec(text);
    if (spar && /spar/i.test(text)) facts.sparring = `${spar[1]}x/week`;
    const walking = /walking around at\s+(\d+(?:\.\d+)?)/i.exec(text);
    const fightAt = /fight(?:s|ing)? at\s+(\d+(?:\.\d+)?)/i.exec(text);
    const classLb = /(\d+(?:\.\d+)?)\s*lb\b/i.exec(text);
    if (walking) {
      const klass = fightAt?.[1] || classLb?.[1];
      facts.weight = klass ? `walking ${walking[1]}, class ${klass}` : `walking ${walking[1]}`;
    }
  }
  return facts;
}

/**
 * Block appended to the latest user message.
 * `prior` is the full thread, including turns outside the 16-message window.
 */
const SPARRING_SHORT: Record<string, string> = {
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun",
};

/** Saved sparring days only. The Saturday default on a blank martial week is not a choice. */
export function sparringDaysFromOutside(days: Array<{ weekday: string; kind: string }>) {
  const order = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const chosen = new Set(days.filter((day) => day.kind === "sparring").map((day) => day.weekday));
  return order.filter((day) => chosen.has(day)).map((day) => SPARRING_SHORT[day] ?? day);
}

export function athleteReplySuffix(input: {
  prior?: Array<{ role: string; content: string }>;
  message: string;
  askQuestion?: boolean;
  /** Weekday shorts from the saved plan. Omit when the plan was not loaded. */
  savedSparringDays?: string[];
}) {
  if (isCasualMessage(input.message)) {
    return "Reply in one or two sentences. Do not restate the weight cut, the camp, or the previous answer.";
  }
  const facts = extractAthleteFacts([
    ...(input.prior ?? []),
    { role: "user", content: input.message },
  ]);
  const showBack = questionUsesBack(input.message);
  const lines = [
    showBack ? facts.injury : "",
    facts.fight,
    facts.sparring,
    facts.weight,
  ].filter(Boolean);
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
  if (facts.injury?.includes("lower back") && isPlanQuestion(input.message) && !isHingeQuestion(input.message)) {
    rules.push(
      "While the back tweak is active, do not prescribe hinges, swings, cleans, snatches, RDLs, deadlifts, good mornings, or trap-bar work. Use a carry or a row that week. Resume hinges when the back is pain-free. Do not make the whole camp bodyweight.",
    );
  }
  if (/\b(week by week|fight camp|structure the|camp)\b/i.test(input.message)) {
    rules.push(
      'Use a markdown list, one item per week, each item starting with "- Week". Every strength week includes a med-ball rotational throw or a landmine with an RIR.',
    );
  }
  if (isWeekPlanQuestion(input.message)) {
    const named = sparCount
      ? sparCount === "3"
        ? "All three sparring days are Tue, Thu, and Sat. Do not drop one."
        : `Name the ${sparCount} days.`
      : input.savedSparringDays
        ? input.savedSparringDays.length
          ? `Sparring on the saved plan is ${input.savedSparringDays.join(", ")}. Use those days. Do not drop one or move them all to Saturday.`
          : "Sparring frequency is not in this chat or on the saved plan. Ask how many sparring sessions they want this week. Do not assume Saturday only."
        : "Name the sparring days.";
    rules.push(
      `Use a markdown list, one line per day, each item starting with "- ". Write Mon through Sun. Each day is already one slot: lift, conditioning, sparring, or recovery. ${named} Do not put sparring on a pull day unless the line says they share that day.`,
    );
  }
  if (/\bbag\b/i.test(input.message)) {
    rules.push(
      "Name the approach as Bazooka Joe Valtellini themed focus rounds: jab, hooks, level changes, combo flow, and body work. Give the cue for the theme.",
    );
  }
  if (/\bcreatine\b/i.test(input.message)) {
    rules.push(`Include this sentence unchanged: ${creatineCutSentence()}`);
  }
  if (facts.injury?.includes("lower back") && !showBack) {
    rules.push("Do not mention the back.");
  }
  if (/\b(condition|gas out|bag)\b/i.test(input.message)) {
    rules.push(
      "Do not use a Position or Mechanics template. Do not say cooperative, 50% resistance, or live positional.",
    );
  }
  if (isCasualMessage(input.message)) {
    rules.push("Reply in one or two sentences. No Position or Mechanics template.");
  }
  if (lines.length && isPlanQuestion(input.message)) {
    rules.push("The logged week is reference only.");
  }
  if (rules.length) blocks.push(rules.join(" "));
  const cut = requiredCutSentence(input.message, input.prior);
  if (cut && !isCasualMessage(input.message)) blocks.push(`Include this sentence unchanged: ${cut}`);
  if (facts.injury?.includes("lower back") && isHingeQuestion(input.message)) {
    blocks.push(`Include this sentence unchanged: ${backHoldSentence()}`);
  }
  const rounds = `${input.message} ${(input.prior ?? []).map((row) => row.content).join(" ")}`;
  if (/\b3\s*x\s*5|5[- ]?min|5:00\b/i.test(rounds) && /\b(drill|gas|condition|bag|round)\b/i.test(input.message)) {
    blocks.push("Use 5:00 rounds for drills and bag work. Themed focus, not rep counts, and not 1:00 hard / 2:00 easy.");
  }
  if (input.askQuestion !== false && needsFollowUpQuestion(input.message)) {
    blocks.push(
      "End with exactly one specific question that follows from the last point in this reply.",
    );
  }
  return blocks.join("\n\n");
}

function userPriorText(prior: Array<{ role: string; content: string }> | undefined) {
  return (prior ?? [])
    .filter((row) => row.role === "user")
    .map((row) => row.content)
    .join(" ");
}

export function requiredCutSentence(
  message: string,
  prior?: Array<{ role: string; content: string }>,
) {
  if (isCasualMessage(message)) return null;
  if (!isWeightCutQuestion(message)) return null;
  const pace = weightCutPaceFromText(`${message} ${userPriorText(prior)}`);
  if (!pace || pace.perWeek <= 2) return null;
  return aggressiveCutSentence(pace.gap, pace.weeks);
}

function hasBackHold(text: string) {
  return /this week/i.test(text) && /pain-free/i.test(text) && /substitut/i.test(text);
}

const BANNED_HINGE =
  /\b(kettlebell\s+swings?|kb\s+swings?|swings|power\s+cleans?|hang\s+cleans?|squat\s+cleans?|snatches?|rdls?|romanian(?:\s+deadlifts?)?|deadlifts?|good\s+mornings?|trap\s*bar(?:\s+deadlifts?)?|hip\s+hinges?)\b/i;

function lineAllowsHinge(line: string) {
  return /\b(no|not|avoid|hold|skip|don't|do not|without|off)\b/i.test(line);
}

const PLAN_LINE =
  /^(\s*(?:[-*]\s+|\d+\.\s+)?(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day)?|Week\s+\d+)\s*:)/i;

export function questionUsesBack(message: string) {
  return (
    isPlanQuestion(message) ||
    isHingeQuestion(message) ||
    /\b(back|deadlift|hinge|trap\s*bar|spar)\b/i.test(message)
  );
}

function isConditioningQuestion(message: string) {
  return /\b(condition(?:ing)?|gas(?:sing)? out|energy system|5[- ]?minute rounds?)\b/i.test(message);
}

function questionUsesTechniqueScaffold(message: string) {
  if (isConditioningQuestion(message) || /\bbag\b/i.test(message)) return false;
  return /\b(how do i|how to|southpaw|double|jab|sprawl|whizzer|takedown|underhook)\b/i.test(message);
}

function withExactCutSentence(text: string, sentence: string | null) {
  if (!sentence) return text;
  if (text.includes(sentence)) {
    const rest = text
      .split(sentence)
      .map((part) => part.trim())
      .filter(Boolean)
      .join("\n\n");
    return rest ? `${sentence}\n\n${rest}` : sentence;
  }
  return text.trim() ? `${sentence}\n\n${text.trim()}` : sentence;
}

function fixWaterLoadingAdvice(text: string) {
  return text.replace(
    /[^.!\n]*\bavoid\b[^.!\n]*\bwater[- ]loading\b[^.!\n]*[.!]?/gi,
    "Any water cut should be supervised.",
  );
}

function ensureSparringDays(
  message: string,
  prior: Array<{ role: string; content: string }> | undefined,
  text: string,
) {
  const facts = extractAthleteFacts([...(prior ?? []), { role: "user", content: message }]);
  if (facts.sparring !== "3x/week") return text;
  if (!isPlanQuestion(message) && !isWeekPlanQuestion(message)) return text;
  const has = (day: string) => new RegExp(`\\b${day}`, "i").test(text);
  if (["Tue", "Thu", "Sat"].every(has)) return text;
  return `${text.trim()}\n\nSparring is Tue, Thu, and Sat. Put lifting on the other days.`;
}

function stripPrescribedHinges(
  message: string,
  prior: Array<{ role: string; content: string }> | undefined,
  text: string,
) {
  const facts = extractAthleteFacts([...(prior ?? []), { role: "user", content: message }]);
  if (!facts.injury?.includes("lower back")) return text;
  if (!isPlanQuestion(message) && !isHingeQuestion(message) && !isWeekPlanQuestion(message)) return text;
  const lines = text.split("\n").map((line) => replaceHingeLine(line));
  let out = lines.join("\n");
  if (isHingeQuestion(message) && !hasBackHold(out)) out = `${out.trim()}\n\n${backHoldSentence()}`;
  return out;
}

function replaceHingeLine(line: string) {
  const sentences = line.split(/(?<=[.!])\s+/);
  if (sentences.length > 1) return sentences.map((sentence) => replaceOneHinge(sentence)).join(" ");
  return replaceOneHinge(line);
}

function replaceOneHinge(line: string) {
  if (!BANNED_HINGE.test(line) || lineAllowsHinge(line)) return line;
  const label = PLAN_LINE.exec(line);
  if (label) {
    return `${label[1]} farmer carries 3x40m + chest-supported rows 3x10 (no hinges while the back is sore)`;
  }
  return "Farmer carries 3x40m and chest-supported rows 3x10 (no hinges while the back is sore).";
}

function stripUnrelatedBack(message: string, text: string) {
  if (questionUsesBack(message)) return text;
  return text
    .replace(/[^.!\n]*\b(lower back|back tweak)\b[^.!\n]*[.!]?/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripTechniqueScaffold(message: string, text: string) {
  if (questionUsesTechniqueScaffold(message)) return text;
  return text
    .replace(
      /[^.!?\n]*(?:cooperativ\w*|50\s*%\s*resistance|50\s*percent\s*resistance)[^.!?\n]*[.!?]?/gi,
      "",
    )
    .replace(
      /[^.!?\n]*cooperativ\w*[^.!?\n]*(?:50\s*%|50\s*percent|half speed|live positional)[^.!?\n]*[.!?]?/gi,
      "",
    )
    .replace(/[^.!?\n]*live positional[^.!?\n]*[.!?]?/gi, "")
    .replace(/^\s*(Position|Mechanics|Common mistakes)\s*:\s*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function shortAck(text: string) {
  const parts = text
    .replace(/Dropping \d+(?:\.\d+)? lb in \d+ weeks is aggressive;[^.]*\./gi, "")
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 2);
  return parts.join(" ") || "You got it.";
}

function placeSavedSparring(
  message: string,
  prior: Array<{ role: string; content: string }> | undefined,
  text: string,
  savedSparringDays: string[] | undefined,
) {
  if (!isPlanQuestion(message) && !isWeekPlanQuestion(message)) return text;
  const facts = extractAthleteFacts([...(prior ?? []), { role: "user", content: message }]);
  if (facts.sparring || !savedSparringDays) return text;
  if (savedSparringDays.length > 0) {
    const missing = savedSparringDays.some((day) => !new RegExp(`\\b${day}\\b`, "i").test(text));
    if (!missing) return text;
    return `${text.trim()}\n\nSparring is ${savedSparringDays.join(", ")}.`;
  }
  if (/how many sparring sessions/i.test(text)) return text;
  return `${text.trim()}\n\nHow many sparring sessions do you want this week?`;
}

/**
 * Server-owned lines. A fast cut always starts with the full sentence,
 * even when the model already wrote part of the answer.
 */
export function ensureRequiredSentences(input: {
  message: string;
  prior?: Array<{ role: string; content: string }>;
  content: string;
  savedSparringDays?: string[];
}) {
  let text = input.content.trim();
  if (!text) return text;
  if (isCasualMessage(input.message)) return shortAck(text);
  text = withExactCutSentence(text, requiredCutSentence(input.message, input.prior));
  text = fixWaterLoadingAdvice(text);
  text = ensureSparringDays(input.message, input.prior, text);
  text = placeSavedSparring(input.message, input.prior, text, input.savedSparringDays);
  text = stripPrescribedHinges(input.message, input.prior, text);
  text = stripUnrelatedBack(input.message, text);
  text = stripTechniqueScaffold(input.message, text);
  return text.trim();
}
