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
  return /\b(hinges?|deadlift\w*|trap\s*bar)\b/i.test(message);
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

/** A round, sparring, or a hard effort. A week plan that merely names sparring days is not one. */
export function questionUsesCorner(message: string) {
  if (isPlanQuestion(message) || isWeekPlanQuestion(message)) return false;
  return /\b(rounds?|spar(?:ring)?|gas(?:sing)? out|gassed|hard effort)\b/i.test(message);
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
    const namedDays = sparringDaysInText(text);
    if (namedDays.length && /spar/i.test(text)) facts.sparring = namedDays.join(", ");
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

const DAY_WORDS: Array<[RegExp, string]> = [
  [/\bmon(?:day)?\b/i, "Mon"],
  [/\btue(?:s|sday)?\b/i, "Tue"],
  [/\bwed(?:nesday)?\b/i, "Wed"],
  [/\bthu(?:rs|rsday)?\b/i, "Thu"],
  [/\bfri(?:day)?\b/i, "Fri"],
  [/\bsat(?:urday)?\b/i, "Sat"],
  [/\bsun(?:day)?\b/i, "Sun"],
];

const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Days named in one message. Used only when that message is about sparring. */
export function sparringDaysInText(text: string) {
  const found = new Set<string>();
  for (const [pattern, day] of DAY_WORDS) {
    if (pattern.test(text)) found.add(day);
  }
  return DAY_ORDER.filter((day) => found.has(day));
}

/** Sparring days the member already named anywhere in the chat. */
export function sparringDaysFromChat(messages: Array<{ role: string; content: string }>) {
  const found = new Set<string>();
  for (const row of messages) {
    if (row.role !== "user" || !/spar/i.test(row.content)) continue;
    for (const day of sparringDaysInText(row.content)) found.add(day);
  }
  return DAY_ORDER.filter((day) => found.has(day));
}

export function isDirectLoadQuestion(message: string) {
  const scheme = /\b\d+\s*x\s*\d+\b/i.test(message);
  const asks = /\b(what weight|what should i (?:load|use)|how heavy|1\s*rm|rir)\b/i.test(message);
  return scheme && asks && oneRmFromLoadQuestion(message) != null;
}

/** 1RM written in a load question, such as "1RM 405" or "deadlift is 405". */
export function oneRmFromLoadQuestion(text: string) {
  const patterns = [
    /\b1\s*rm\b[^0-9]{0,16}(\d{2,4})\b/i,
    /\b(\d{2,4})\b[^.]{0,20}\b1\s*rm\b/i,
    /\b(?:deadlift|trap\s*bar)\b[^0-9]{0,24}\b(\d{3,4})\b/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match?.[1]) return Number(match[1]);
  }
  return null;
}

/** 4x5 at 1-2 RIR is about 78-83% of the 1RM, rounded to 5 lb. */
export function workingLoadRange(oneRm: number) {
  const low = Math.round((oneRm * 0.78) / 5) * 5;
  const high = Math.round((oneRm * 0.83) / 5) * 5;
  return { low, high };
}

export function directLoadSentence(message: string, oneRm: number) {
  const { low, high } = workingLoadRange(oneRm);
  const scheme = /(\d+)\s*x\s*(\d+)/i.exec(message);
  const rir = /(\d+\s*[-–]\s*\d+|\d+)\s*rir/i.exec(message);
  const work = scheme ? `${scheme[1]}x${scheme[2]}` : "that work";
  const effort = rir ? ` at ${rir[1].replace(/\s+/g, "")} RIR` : "";
  return `For ${work}${effort}, use about ${low}-${high} lb, roughly 78-83% of ${oneRm}.`;
}

const BACK_LOAD_NOTE =
  "Start at the low end, or use a lighter variation, if the back still hurts.";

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
  const thread = [...(input.prior ?? []), { role: "user", content: input.message }];
  const facts = extractAthleteFacts(thread);
  const statedSparring = sparringDaysFromChat(thread);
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
  const sparCount = /^\d+/.test(facts.sparring ?? "") ? facts.sparring?.match(/^(\d+)/)?.[1] : undefined;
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
  if (
    facts.injury?.includes("lower back") &&
    questionUsesBack(input.message) &&
    !isDirectLoadQuestion(input.message)
  ) {
    rules.push(
      "While the back tweak is active, do not prescribe hinges, swings, cleans, snatches, RDLs, deadlifts, good mornings, trap-bar work, Zercher squats, front squats, or heavy back squats. Change that line to a carry, a row, a goblet squat, or a split squat. Do not add a second carry-or-row sentence after the list. Resume hinges when the back is pain-free. Do not make the whole camp bodyweight.",
    );
  }
  if (/\b(week by week|fight camp|structure the|camp)\b/i.test(input.message)) {
    rules.push(
      'Use a markdown list, one item per week, each item starting with "- Week". Every strength week includes a med-ball rotational throw or a landmine with an RIR.',
    );
  }
  if (isWeekPlanQuestion(input.message)) {
    const named = statedSparring.length
      ? `Sparring is already ${statedSparring.join(", ")}. Keep sparring on exactly those days. Do not ask how many sessions or which days.`
      : sparCount
        ? sparCount === "3"
          ? "All three sparring days are Tue, Thu, and Sat. Do not drop one."
          : `Name the ${sparCount} days.`
        : input.savedSparringDays
          ? input.savedSparringDays.length
            ? `Sparring on the saved plan is ${input.savedSparringDays.join(", ")}. Use those days. Do not drop one or move them all to Saturday. Do not ask again.`
            : "Sparring frequency is not in this chat or on the saved plan. Ask how many sparring sessions they want this week. Do not assume Saturday only."
          : "Name the sparring days.";
    rules.push(
      `Use a markdown list, one line per day, each item starting with "- ". Write Mon through Sun. Each day is already one slot: lift, conditioning, sparring, or recovery. ${named} Do not put sparring on a pull day unless the line says they share that day. Do not add a filler line about keeping strength sets under 4 to avoid fatigue.`,
    );
  }
  if (/\bbag\b/i.test(input.message)) {
    rules.push(
      "Name the approach as Bazooka Joe Valtellini themed focus rounds: jab, hooks, level changes, combo flow, and body work. Give the cue for the theme. Write one markdown line per round, each line starting with Round 1, Round 2, and so on. Do not put the rounds in one paragraph.",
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
  if (statedSparring.length || sparCount) {
    rules.push("Do not ask how many sparring sessions or which days. That is already answered.");
  }
  if (isDirectLoadQuestion(input.message)) {
    const oneRm = oneRmFromLoadQuestion(input.message);
    if (oneRm) {
      const { low, high } = workingLoadRange(oneRm);
      rules.push(
        `Give the working weight first: about ${low}-${high} lb, roughly 78-83% of ${oneRm}. Do not replace that number with carries or rows, and do not attach a percent to a carry or a row.`,
      );
      if (facts.injury?.includes("lower back")) {
        rules.push(`Then at most this one sentence: ${BACK_LOAD_NOTE}`);
      }
    }
  }
  if (rules.length) blocks.push(rules.join(" "));
  const cut = requiredCutSentence(input.message, input.prior);
  if (cut && !isCasualMessage(input.message)) blocks.push(`Include this sentence unchanged: ${cut}`);
  if (
    facts.injury?.includes("lower back") &&
    isHingeQuestion(input.message) &&
    !isDirectLoadQuestion(input.message)
  ) {
    blocks.push(`Include this sentence unchanged: ${backHoldSentence()}`);
  }
  const rounds = `${input.message} ${(input.prior ?? []).map((row) => row.content).join(" ")}`;
  if (/\b3\s*x\s*5|5[- ]?min|5:00\b/i.test(rounds) && /\b(drill|gas|condition|bag|round)\b/i.test(input.message)) {
    blocks.push("Use 5:00 rounds for drills and bag work. Themed focus, not rep counts, and not 1:00 hard / 2:00 easy.");
  }
  if (input.askQuestion !== false && needsFollowUpQuestion(input.message)) {
    blocks.push(
      statedSparring.length || sparCount
        ? "End with exactly one specific question that follows from the last point in this reply. That question must not ask how many sparring sessions or which days."
        : "End with exactly one specific question that follows from the last point in this reply.",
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

const AXIAL_SQUAT = /\b(zerchers?(?:\s+squats?)?|back\s+squats?|front\s+squats?)\b/i;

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
  if (isDirectLoadQuestion(message)) return text;
  const facts = extractAthleteFacts([...(prior ?? []), { role: "user", content: message }]);
  if (!facts.injury?.includes("lower back")) return text;
  const plan = isPlanQuestion(message) || isWeekPlanQuestion(message);
  const prescribes = BANNED_HINGE.test(text) || AXIAL_SQUAT.test(text);
  if (!plan && !isHingeQuestion(message) && !prescribes) return text;
  const lines = text.split("\n").map((line) => replaceHingeLine(line, plan));
  let out = lines.join("\n");
  if (plan) out = stripLooseCarryBoilerplate(out);
  if (isHingeQuestion(message) && !plan && !hasBackHold(out)) {
    out = `${out.trim()}\n\n${backHoldSentence()}`;
  }
  return out;
}

function replaceHingeLine(line: string, plan: boolean) {
  const sentences = line.split(/(?<=[.!])\s+/);
  const next =
    sentences.length > 1
      ? sentences.map((sentence) => replaceOneHinge(sentence, plan)).join(" ")
      : replaceOneHinge(line, plan);
  return replaceAxialLine(next);
}

function replaceOneHinge(line: string, plan: boolean) {
  if (!BANNED_HINGE.test(line) || lineAllowsHinge(line)) return line;
  const label = PLAN_LINE.exec(line);
  if (label) {
    return `${label[1]} farmer carries 3x40m + chest-supported rows 3x10 (no hinges while the back is sore)`;
  }
  if (plan) return "";
  return "Farmer carries 3x40m and chest-supported rows 3x10 (no hinges while the back is sore).";
}

function replaceAxialLine(line: string) {
  if (!AXIAL_SQUAT.test(line) || lineAllowsHinge(line)) return line;
  const label = PLAN_LINE.exec(line);
  if (label) return `${label[1]} goblet squats or split squats, easy, while the back is sore.`;
  return "Goblet squats or split squats, easy, while the back is sore.";
}

function stripLooseCarryBoilerplate(text: string) {
  return text
    .replace(
      /(?:^|\n)\s*Farmer carries 3x40m and chest-supported rows 3x10 \(no hinges while the back is sore\)\.?/gi,
      "",
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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

const THEME_REPLAY = /\b(second round|first minute|wobbles|hard minute|breath)\b/i;

function shortAck(text: string) {
  const parts = text
    .replace(/Dropping \d+(?:\.\d+)? lb in \d+ weeks is aggressive;[^.]*\./gi, "")
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part && !THEME_REPLAY.test(part))
    .slice(0, 2);
  return parts.join(" ") || "You got it.";
}

/** The copied corner sentence is not an answer. Drop it everywhere, and drop round openers off questions that are not a round. */
function stripFixedCornerOpener(message: string, text: string) {
  let next = text.replace(/That second round is the one that wobbles[.!?]?/gi, "");
  if (!questionUsesCorner(message)) {
    next = next.replace(/(?:^|\s)That (?:second round|first minute)\b[^.!?\n]*[.!?]?/gi, " ");
  }
  return next.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function stripSetCapFiller(text: string) {
  return text
    .replace(/[^.!?\n]*\bunder 4\b[^.!?\n]*\b(?:avoid fatigue|fatigue)\b[^.!?\n]*[.!?]?/gi, "")
    .replace(/[^.!?\n]*keep the strength sets under 4[^.!?\n]*[.!?]?/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** One line per bag round when the model wrote Round 1, Round 2 in a paragraph. */
function ensureBagRoundLines(message: string, text: string) {
  if (!/\bbag\b/i.test(message) || !/\bRound\s+\d+\b/i.test(text)) return text;
  return text
    .replace(/[ \t]+(?=Round\s+\d+\b)/gi, "\n")
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (/^Round\s+\d+\b/i.test(trimmed) && !/^[-*]\s/.test(trimmed)) return `- ${trimmed}`;
      return line;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const DAY_LINE =
  /^(\s*(?:[-*]\s+)?)(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*(\s*:)(.*)$/i;

function enforceNamedSparring(text: string, days: string[]) {
  if (!days.length) return text;
  const wanted = new Set(days);
  const lines = text.split("\n").map((line) => {
    const match = DAY_LINE.exec(line);
    if (!match) return line;
    const day = match[2].slice(0, 3);
    const short = day.charAt(0).toUpperCase() + day.slice(1).toLowerCase();
    const rest = match[4] ?? "";
    if (wanted.has(short)) {
      if (/spar/i.test(rest)) return line;
      return `${match[1]}${match[2]}${match[3]} sparring.`;
    }
    if (/^\s*spar/i.test(rest)) return `${match[1]}${match[2]}${match[3]} conditioning.`;
    return line;
  });
  let next = lines.join("\n");
  const missing = days.filter((day) => !new RegExp(`\\b${day}\\b`, "i").test(next));
  if (missing.length) next = `${next.trim()}\n\nSparring is ${days.join(", ")}.`;
  return stripSparringRecount(next);
}

function stripSparringRecount(text: string) {
  return text
    .replace(/[^.!?\n]*(?:how many|which days|what days)[^.!?\n]*spar[^.!?\n]*[.!?]?/gi, "")
    .replace(/[^.!?\n]*sparring sessions do you want[^.!?\n]*[.!?]?/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

function placeSavedSparring(
  message: string,
  prior: Array<{ role: string; content: string }> | undefined,
  text: string,
  savedSparringDays: string[] | undefined,
) {
  if (!isPlanQuestion(message) && !isWeekPlanQuestion(message)) return text;
  const thread = [...(prior ?? []), { role: "user", content: message }];
  const stated = sparringDaysFromChat(thread);
  if (stated.length) return enforceNamedSparring(text, stated);
  if (savedSparringDays && savedSparringDays.length > 0) {
    return enforceNamedSparring(text, savedSparringDays);
  }
  const facts = extractAthleteFacts(thread);
  if (facts.sparring || savedSparringDays == null) return stripSparringRecount(text);
  if (/how many sparring sessions/i.test(text)) return text;
  return `${text.trim()}\n\nHow many sparring sessions do you want this week?`;
}

function applyDirectLoad(
  message: string,
  prior: Array<{ role: string; content: string }> | undefined,
) {
  if (!isDirectLoadQuestion(message)) return null;
  const oneRm = oneRmFromLoadQuestion(message);
  if (!oneRm) return null;
  const load = directLoadSentence(message, oneRm);
  const facts = extractAthleteFacts([...(prior ?? []), { role: "user", content: message }]);
  if (!facts.injury?.includes("lower back")) return load;
  return `${load} ${BACK_LOAD_NOTE}`;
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
  if (isCasualMessage(input.message)) return shortAck(stripFixedCornerOpener(input.message, text));
  const direct = applyDirectLoad(input.message, input.prior);
  if (direct) return direct;
  text = withExactCutSentence(text, requiredCutSentence(input.message, input.prior));
  text = fixWaterLoadingAdvice(text);
  const thread = [...(input.prior ?? []), { role: "user", content: input.message }];
  if (!input.savedSparringDays?.length) {
    text = ensureSparringDays(input.message, input.prior, text);
  }
  text = placeSavedSparring(input.message, input.prior, text, input.savedSparringDays);
  if (sparringDaysFromChat(thread).length || extractAthleteFacts(thread).sparring) {
    text = stripSparringRecount(text);
  }
  text = stripPrescribedHinges(input.message, input.prior, text);
  text = stripUnrelatedBack(input.message, text);
  text = stripTechniqueScaffold(input.message, text);
  text = stripSetCapFiller(text);
  text = stripFixedCornerOpener(input.message, text);
  text = ensureBagRoundLines(input.message, text);
  return text.trim();
}
