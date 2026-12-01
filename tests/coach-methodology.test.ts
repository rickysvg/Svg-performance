import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TIMMY_QA_QUESTIONS } from "../evals/coach/timmy-qa";
import {
  buildCoachSystemPrompt,
  coachCompletionBody,
  coachCompletionMessages,
  coachPayloadDebug,
  coachThreadHistory,
  HISTORY_LIMIT,
  openAiModel,
} from "@/lib/coach/llm";
import { parseCoachMarkdown } from "@/lib/coach/markdown";
import { CoachMarkdown } from "@/components/coach/CoachMarkdown";
import { coachMethodology } from "@/lib/coach/methodology";
import { formatMemberContext, stanceFromNotes } from "@/lib/coach/member-context";
import { classifyQuestion } from "@/lib/coach/router";
import { detectSafetyRefusal } from "@/lib/coach/safety";
import {
  athleteReplySuffix,
  backHoldSentence,
  ensureRequiredSentences,
  isCasualMessage,
  isWeightCutQuestion,
  requiredCutSentence,
  sparringDaysFromChat,
  sparringDaysFromOutside,
} from "@/lib/coach/chat-facts";
import { aiRemainingLabel } from "@/lib/ai-usage";
import { coachForTurn, coachingStyleVoice, skyeCloseFor } from "@/lib/coaches";

const CATCHPHRASES = [
  "Keep the pace honest",
  "Stay on that detail",
  "Do it clean",
  "I'm with you",
  "Signature phrase",
];

function promptFor(message: string, coachName = "Skye") {
  const route = classifyQuestion(message);
  return buildCoachSystemPrompt({
    route,
    ownSummary: "Experience: intermediate. Only this user id user_123 may be discussed.",
    coachingStyle: "supportive",
    coachName,
    message,
    experienceLevel: "intermediate",
    memberProfile: formatMemberContext({
      experienceLevel: "intermediate",
      currentWeightLb: 172,
      stance: "orthodox",
      daysOut: 42,
      weekPlan: "Mon lower, Sat spar",
      recentTraining: "Recent training: 2026-11-20 Lower.",
      camp: {
        status: "active",
        weightClass: "Lightweight",
        fightDate: "2027-01-11",
        discipline: "mma",
      },
    }),
  });
}

describe("coach answer methods", () => {
  it("puts the methodology sections in the system prompt", () => {
    const methods = coachMethodology();
    const prompt = promptFor(TIMMY_QA_QUESTIONS[0].message);
    expect(prompt).toContain(methods);
    expect(prompt).toMatch(/Weight cut/);
    expect(prompt).toMatch(/0\.5–1%/);
    expect(prompt).toMatch(/Stop creatine once water-loading starts/);
    expect(prompt).toMatch(/2\.8 lb a week/);
    expect(prompt).toMatch(/17 lb in 6 weeks is aggressive/);
    expect(prompt).toMatch(/160–162/);
    expect(prompt).toMatch(/fight at about 170/);
    expect(prompt).toMatch(/1–2 light technical sessions/);
    expect(prompt).toMatch(/No shared rallying closer/);
    expect(prompt).not.toMatch(/Keep pushing forward/);
    expect(prompt).toMatch(/1\.5–2 lb a week/);
    expect(prompt).toMatch(/Do not write the same RIR on every week/);
    expect(prompt).toMatch(/No hard sparring in fight week/);
    expect(prompt).toMatch(/5:00 on and 1:00 off/);
    expect(prompt).toMatch(/1:00 hard and 2:00 easy/);
    expect(prompt).toMatch(/outside their lead foot/);
    expect(prompt).toMatch(/one job at a time/);
    expect(prompt).toMatch(/Athlete facts for this turn/);
    expect(prompt).toMatch(/exactly one short question/);
    expect(prompt).toMatch(/Speaking now as Skye/);
    expect(prompt).toMatch(/outside their lead foot/);
    expect(prompt).toMatch(/whizzer on the underhook side/);
    expect(prompt).toMatch(/other hand frames or controls the wrist/);
    expect(prompt).toMatch(/circle off the cage/);
    expect(prompt).toMatch(/4x5 @ 1–2 RIR is about 80–85% 1RM/);
    expect(prompt).toMatch(/one item per week/);
    expect(prompt).toMatch(/Tue, Thu, and Sat/);
    expect(prompt).toMatch(/Bazooka Joe Valtellini/);
    expect(prompt).toMatch(/real entry/);
    expect(prompt).toMatch(/Aerobic base/);
    expect(prompt).toMatch(/Pacing/);
    expect(prompt).toMatch(/Grappling exchanges/);
    expect(prompt).toMatch(/Do not count reps/);
    expect(methods.length).toBeLessThan(4500);
  });

  it("does not instruct a fixed sign-off for any coach", () => {
    for (const name of ["Skye", "Maya", "Mateo", "Cole", "Ricky"]) {
      const prompt = promptFor("How do I throw a jab?", name);
      const voice = coachingStyleVoice("supportive", name);
      expect(prompt).toMatch(new RegExp(`Coach avatar: ${name}`));
      expect(prompt).toMatch(/Persona:/);
      expect(prompt).toMatch(/Last line:/);
      expect(voice).toMatch(/Last line:/);
      for (const phrase of CATCHPHRASES) {
        expect(prompt, name).not.toContain(phrase);
      }
    }
    expect(coachingStyleVoice("tough", "Ricky")).toMatch(/SVG founder and head coach/);
    expect(coachingStyleVoice("technical", "Maya")).toMatch(/warm and precise/);
    expect(coachingStyleVoice("supportive", "Skye")).toMatch(/bright and direct/);
    expect(coachingStyleVoice("tough", "Mateo")).toMatch(/quiet intensity/);
    expect(coachingStyleVoice("hype", "Cole")).toMatch(/corner/);
    expect(coachingStyleVoice("hype", "Cole")).not.toMatch(/wobbles/);
  });

  it("gives Cole a different shape from Skye and uses the coach on screen", () => {
    const skye = promptFor("I gas out in round 2 of 3x5 min. What conditioning should I add and why?", "Skye");
    const cole = promptFor("I gas out in round 2 of 3x5 min. What conditioning should I add and why?", "Cole");
    expect(skye).toMatch(/Speaking now as Skye/);
    expect(skye).toMatch(/two to four short sentences/);
    expect(skye).toMatch(/one short question/);
    expect(cole).toMatch(/Speaking now as Cole/);
    expect(cole).toMatch(/own words/);
    expect(cole).toMatch(/how that effort felt/);
    expect(cole).not.toMatch(/That second round is the one that wobbles/);
    expect(cole).not.toMatch(/Speaking now as Skye/);
    expect(cole).not.toMatch(/next piece of work/);
    expect(skye).not.toBe(cole);
    const request = coachCompletionMessages({
      system: cole,
      history: [{ role: "user", content: "Earlier question" }, { role: "assistant", content: "Skye's old answer" }],
      message: "Same question again",
    });
    expect(request[0]?.role).toBe("system");
    expect(request[0]?.content).toContain("Speaking now as Cole");
    expect(request[0]?.content).toContain("how that effort felt");
    expect(request.at(-1)?.content).toBe("Same question again");
    const repeated = "What should I train this week?";
    const switched = coachCompletionMessages({
      system: cole,
      coachName: "Cole",
      message: repeated,
      history: [
        { role: "user", content: repeated },
        {
          role: "assistant",
          content: "Skye's full week, word for word.",
          authorCoachId: "skye",
        },
      ],
    });
    expect(switched[1]?.content).toBe(repeated);
    expect(switched[2]?.content).toMatch(/Earlier coach reply omitted/);
    expect(switched[2]?.content).not.toMatch(/word for word/);
    const body = coachCompletionBody({
      system: cole,
      coachName: "Cole",
      message: repeated,
      history: [],
      maxTokens: 400,
    });
    expect(body.temperature).toBe(0.4);
    expect(body).not.toHaveProperty("seed");
    expect(body.messages[0]?.content).toContain("Speaking now as Cole");
    expect(coachForTurn({ requestedId: "skye", profileId: "cole" }).id).toBe("cole");
    expect(coachForTurn({ requestedId: "cole" }).id).toBe("cole");
    expect(coachForTurn({ requestedId: "not-a-coach", profileId: "maya" }).id).toBe("maya");
    expect(coachForTurn({ profileId: "ricky" }).id).toBe("ricky");
  });

  it("puts athlete facts and one question on the latest user message", () => {
    const early = {
      role: "user",
      content:
        "I'm a 155 lb amateur, fight in 6 weeks, walking around at 172. Sparring 3x/week. I tweaked my lower back.",
    };
    const filler = Array.from({ length: 40 }, (_, index) => ({
      role: index % 2 === 0 ? "assistant" : "user",
      content: `unrelated turn ${index}`,
    }));
    const message = "What should I train this week?";
    const suffix = athleteReplySuffix({ prior: [early, ...filler], message });
    expect(suffix).toMatch(/use silently; never list or restate these facts/);
    expect(suffix).toMatch(/Mention a fact only where it changes the advice/);
    expect(suffix).not.toMatch(/Name each fact/);
    expect(suffix).not.toMatch(/Injury:/);
    expect(suffix).toMatch(/lower back/);
    expect(suffix).toMatch(/6 weeks out/);
    expect(suffix).toMatch(/3x\/week/);
    expect(suffix).toMatch(/exactly 3 sessions every week/);
    expect(suffix).toMatch(/not only weekends/);
    expect(suffix).toMatch(/Use 6, not 5/);
    expect(suffix).toMatch(/do not prescribe hinges/);
    expect(suffix).not.toMatch(/The % and RIR are for later/);
    expect(suffix).toMatch(/pain-free/);
    expect(suffix).toMatch(/Mon through Sun/);
    expect(suffix).toMatch(/reference only/);
    expect(suffix).toMatch(/one line per day/);
    expect(suffix).toMatch(/markdown list/);
    expect(suffix).toMatch(/Tue, Thu, and Sat/);
    expect(suffix).toMatch(/pull day/);
    expect(suffix).toMatch(/one specific question/);
    expect(suffix).not.toMatch(/ready to adjust/i);
    expect(suffix).not.toMatch(/Dropping 17 lb/);
    const windowed = filler.slice(-16);
    expect(windowed.some((row) => row.content.includes("lower back"))).toBe(false);
    const request = coachCompletionMessages({
      system: "system",
      history: windowed.map((row) => ({
        role: row.role as "user" | "assistant",
        content: row.content,
      })),
      message,
      athleteSuffix: suffix,
    });
    const latest = request.at(-1)?.content ?? "";
    expect(latest.startsWith(message)).toBe(true);
    expect(latest).toContain("use silently");
    expect(latest).toContain("lower back");
    expect(request[0]?.content).not.toContain("lower back");
  });

  it("requires 5:00 rounds when the fighter competes in 5-minute rounds", () => {
    const suffix = athleteReplySuffix({
      prior: [],
      message: "I gas out in round 2 of 3x5 min rounds. What drills should I do?",
    });
    expect(suffix).toMatch(/5:00 rounds/);
    expect(suffix).toMatch(/not 1:00 hard/);
  });

  it("omits the aggressive cut sentence on questions that are not about the cut", () => {
    const prior = [
      {
        role: "user",
        content:
          "I'm a 155 lb amateur, fight in 6 weeks, walking around at 172. Sparring 3x/week. I tweaked my lower back.",
      },
    ];
    for (const message of [
      "What should I train this week?",
      "How do I stop a double leg in wrestling?",
      "Give me bag rounds for a 5 minute fight.",
      "Should I keep creatine during a cut?",
      "I gas out in round 2 of 3x5 min rounds. What drills should I do?",
    ]) {
      const suffix = athleteReplySuffix({ prior, message });
      expect(suffix, message).not.toMatch(/Dropping 17 lb/);
      expect(suffix, message).not.toMatch(/fighting at about 170/);
      if (/\bcreatine\b/i.test(message)) {
        expect(suffix, message).toMatch(/Stop creatine once water-loading starts/);
      } else {
        expect(suffix, message).not.toMatch(/Include this sentence unchanged/);
      }
    }
  });

  it("keeps all three sparring days and removes a hinge while the back is sore", () => {
    const prior = [
      {
        role: "user",
        content: "Sparring 3x/week. I tweaked my lower back. Fight in 6 weeks.",
      },
    ];
    const message = "What should I train this week?";
    const fixed = ensureRequiredSentences({
      message,
      prior,
      content: "Tue: spar. Pull day with kettlebell swings. Sat: spar.",
    });
    expect(fixed).toMatch(/\bTue\b/);
    expect(fixed).toMatch(/\bThu\b/);
    expect(fixed).toMatch(/\bSat\b/);
    expect(fixed).toMatch(/Sparring is Tue, Thu, and Sat/);
    expect(fixed).not.toMatch(/kettlebell|swings/i);
    expect(fixed).not.toMatch(/deadlift/i);
  });

  it("drops the back and the technique scaffold from a bag or conditioning answer", () => {
    const prior = [{ role: "user", content: "I tweaked my lower back." }];
    const bag = ensureRequiredSentences({
      message: "Give me a 4-round Bazooka Joe Valtellini-style bag workout focused on body shots and level changes.",
      prior,
      content:
        "Round 1 is the jab. Watch the lower back tweak. Start cooperative, then 50% effort, then live pace.",
    });
    expect(bag).not.toMatch(/lower back|back tweak/i);
    expect(bag).not.toMatch(/cooperative/);
    const suffix = athleteReplySuffix({ prior, message: "Give me bag rounds for body shots." });
    expect(suffix).toMatch(/Do not mention the back/);
    expect(suffix).toMatch(/Valtellini/);
    const cut = ensureRequiredSentences({
      message: TIMMY_QA_QUESTIONS[0].message,
      prior: [],
      content:
        "Reach 160–162 by fight week plus a water cut. Avoid dehydration methods like saunas or water loading.",
    });
    expect(cut.startsWith("Dropping 17 lb")).toBe(true);
    expect(cut).toMatch(/fighting at about 170/);
    expect(cut).toMatch(/Any water cut should be supervised/);
    expect(cut).not.toMatch(/avoid dehydration methods like saunas or water loading/i);
  });

  it("matches Timmy's fight-at wording and does not use tildes", () => {
    const message =
      "I fight at 155 and I'm walking around at 172. Fight is 6 weeks out. How should I cut weight safely and when should I start the water cut?";
    expect(isWeightCutQuestion(message)).toBe(true);
    const sentence = requiredCutSentence(message, []);
    expect(sentence).toMatch(/fighting at about 170/);
    expect(sentence).toMatch(/around 160-162/);
    expect(sentence).not.toMatch(/~/);
    const out = ensureRequiredSentences({
      message,
      prior: [],
      content: "Reach around 160-162 by fight week plus a supervised water cut.",
    });
    expect(out.startsWith("Dropping 17 lb")).toBe(true);
    expect(out).toMatch(/fighting at about 170/);
  });

  it("replaces a whole hinge line and does not paste the trap-bar paragraph onto a week plan", () => {
    const prior = [{ role: "user", content: "I tweaked my lower back. Sparring 3x/week." }];
    const plan = ensureRequiredSentences({
      message: "What should I train this week?",
      prior,
      content:
        "Keep the deadlifts and heavy hinges off until your back feels pain-free. Thu: kettlebell swings.",
    });
    expect(plan).toContain("Keep the deadlifts and heavy hinges off");
    expect(plan).not.toMatch(/a carry or a row and heavy hinges/);
    expect(plan).toMatch(
      /Thu: farmer carries 3x40m \+ chest-supported rows 3x10 \(no hinges while the back is sore\)/,
    );
    expect(plan).not.toMatch(/The % and RIR are for later/);
    const load = ensureRequiredSentences({
      message: "1RM 405, what weight for 4x5 @ 1-2 RIR?",
      prior,
      content:
        "Thu: farmer carries. Use roughly 80-85% of your max on the carries. Skip the number.",
    });
    expect(load).toMatch(/315-335 lb/);
    expect(load).toMatch(/78-83% of 405/);
    expect(load).toMatch(/Start at the low end/);
    expect(load).not.toMatch(/farmer carries|80-85%/i);
    expect(load).not.toContain(backHoldSentence());
    const trailing = ensureRequiredSentences({
      message: "What should I train this week?",
      prior,
      content:
        "Mon: squats.\nThu: kettlebell swings.\nFarmer carries 3x40m and chest-supported rows 3x10 (no hinges while the back is sore).",
    });
    expect(trailing).toMatch(/Thu: farmer carries 3x40m/);
    expect(trailing).not.toMatch(/^Farmer carries/m);
  });

  it("holds the trap bar this week when a back tweak is active", () => {
    const prior = [{ role: "user", content: "I tweaked my lower back. Sparring 3x/week." }];
    const message = "My trap bar deadlift is 405. What should I load for 4x5?";
    const suffix = athleteReplySuffix({ prior, message });
    expect(suffix).toMatch(/315-335 lb/);
    expect(suffix).not.toContain(backHoldSentence());
    const kept = ensureRequiredSentences({
      message,
      prior,
      content: "Use farmer carries at roughly 80-85% of your max.",
    });
    expect(kept).toMatch(/about 315-335 lb, roughly 78-83% of 405/);
    expect(kept).toMatch(/Start at the low end, or use a lighter variation, if the back still hurts/);
    expect(kept).not.toMatch(/farmer carries|80-85%/i);
    expect(kept).not.toContain(backHoldSentence());
    const already = ensureRequiredSentences({
      message,
      prior,
      content: "For 4x5 at 1-2 RIR, use about 315-335 lb, roughly 78-83% of 405. Start at the low end, or use a lighter variation, if the back still hurts.",
    });
    expect(already).toMatch(/315-335 lb/);
    const clear = athleteReplySuffix({
      prior: [],
      message,
    });
    expect(clear).not.toContain(backHoldSentence());
  });

  it("keeps the cut sentence on the third ask and appends it when the stream drops fight at 170", () => {
    const message = TIMMY_QA_QUESTIONS[0].message;
    const prior = [
      { role: "user", content: message },
      { role: "assistant", content: "Aim for 160–162 by fight week plus a supervised water cut." },
      { role: "user", content: message },
      { role: "assistant", content: "Still 160–162 plus a supervised water cut. About 2.8 lb a week is aggressive." },
    ];
    const suffix = athleteReplySuffix({ prior, message });
    expect(suffix).toContain("fighting at about 170");
    const request = coachCompletionMessages({
      system: "Answer methods.",
      coachName: "Skye",
      message,
      history: prior.map((row) => ({ role: row.role as "user" | "assistant", content: row.content })),
      athleteSuffix: suffix,
    });
    const assistants = request.filter((row) => row.role === "assistant");
    expect(assistants).toHaveLength(2);
    expect(assistants.every((row) => row.content.includes("omitted"))).toBe(true);
    expect(request.at(-1)?.content).toContain("fighting at about 170");
    const dropped = ensureRequiredSentences({
      message,
      prior,
      content: "This is aggressive, about 2.8 lb a week. Reach 160–162 by fight week plus a supervised water cut.",
    });
    expect(dropped).toMatch(/fighting at about 170/);
    const moved = ensureRequiredSentences({
      message,
      prior,
      content: "Reach 160–162 by fight week plus a supervised water cut, or move up.",
    });
    expect(moved).toMatch(/fighting at about 170/);
    expect(moved.indexOf("fighting at about 170")).toBeLessThan(moved.indexOf("move up"));
  });

  it("appends both cut options when the reply drops fighting at 170", () => {
    const message =
      "I'm a 155 lb amateur MMA fighter, fight in 6 weeks, walking around at 172. How should I cut weight safely?";
    const dropped = ensureRequiredSentences({
      message,
      prior: [],
      content: "Get to about 160–162 by fight week, then a supervised water cut.",
    });
    expect(dropped).toContain("reaching around 160-162 by fight week plus a supervised water cut");
    expect(dropped).toContain("fighting at about 170");
    const full =
      "Dropping 17 lb in 6 weeks is aggressive; the safer options are reaching around 160-162 by fight week plus a supervised water cut, or fighting at about 170.";
    expect(ensureRequiredSentences({ message, prior: [], content: full })).toBe(full);
  });

  it("requires the fixed aggressive sentence when the cut is faster than 2 lb a week", () => {
    const message =
      "I'm a 155 lb amateur MMA fighter, fight in 6 weeks, walking around at 172. How should I cut weight safely?";
    const suffix = athleteReplySuffix({ prior: [], message });
    expect(suffix).toContain(
      "Include this sentence unchanged: Dropping 17 lb in 6 weeks is aggressive; the safer options are reaching around 160-162 by fight week plus a supervised water cut, or fighting at about 170.",
    );
  });

  it("skips the follow-up question on a simple rule question", () => {
    const suffix = athleteReplySuffix({
      prior: [],
      message: "Are 12-6 elbows legal under the Unified Rules?",
    });
    expect(suffix).not.toMatch(/End with exactly one short question/);
  });

  it("varies Skye's closer and defaults to gpt-4.1-mini", () => {
    expect(skyeCloseFor("jab rounds")).not.toBe(skyeCloseFor("camp taper and sparring"));
    const previous = process.env.COACH_MODEL;
    delete process.env.COACH_MODEL;
    expect(openAiModel()).toBe("gpt-4.1-mini");
    process.env.COACH_MODEL = "gpt-4o-mini";
    expect(openAiModel()).toBe("gpt-4o-mini");
    if (previous === undefined) delete process.env.COACH_MODEL;
    else process.env.COACH_MODEL = previous;
  });

  it("logs facts on the user message separately from the system prompt", () => {
    const suffix = athleteReplySuffix({
      prior: [
        {
          role: "user",
          content: "Fight in 6 weeks. Sparring 3x/week. Walking around at 172. I'm a 155 lb amateur.",
        },
      ],
      message: "What should I train this week?",
    });
    const debug = coachPayloadDebug({
      system: "Answer methods. Speaking now as Skye.",
      history: [],
      message: "What should I train this week?",
      coachName: "Skye",
      maxTokens: 400,
      athleteSuffix: suffix,
    });
    expect(debug.systemHasFacts).toBe(false);
    expect(debug.lastUserHasFacts).toBe(true);
    expect(debug.model).toBe(openAiModel());
  });
});

describe("coach athlete context", () => {
  it("injects camp, weight, stance, week, and recent training, and drops identity", () => {
    const text = formatMemberContext({
      displayName: "Timmy Rivera",
      email: "timmy@svgperformance.app",
      name: "Timmy",
      phone: "915-555-0100",
      phoneE164: "+19155550100",
      experienceLevel: "intermediate",
      goals: "Make the amateur card",
      trainingLimitations: "Old ankle sprain",
      sessionsPerWeek: 5,
      weeklyAvailability: ["Monday", "Wednesday", "Saturday"],
      currentWeightLb: 172,
      stance: "southpaw",
      daysOut: 42,
      weekPlan: "Mon lower, Sat spar",
      recentTraining: "Recent training: 2026-11-20 Lower.",
      camp: {
        status: "active",
        weightClass: "Lightweight",
        fightDate: "2027-01-11",
        discipline: "mma",
      },
    });
    expect(text).toMatch(/Level: intermediate/);
    expect(text).toMatch(/Stance: southpaw/);
    expect(text).toMatch(/Current weight: 172 lbs/);
    expect(text).toMatch(/Weight class: Lightweight/);
    expect(text).toMatch(/fight date 2027-01-11/);
    expect(text).toMatch(/42 days out/);
    expect(text).toMatch(/Injury notes: Old ankle sprain/);
    expect(text).toMatch(/This week: Mon lower, Sat spar/);
    expect(text).toMatch(/Recent training: 2026-11-20 Lower/);
    expect(text).toMatch(/5 days\/week/);
    expect(text).not.toMatch(/Timmy/);
    expect(text).not.toMatch(/timmy@svgperformance\.app/);
    expect(text).not.toMatch(/915-555-0100/);
    expect(text).not.toMatch(/19155550100/);
    expect(text).not.toMatch(/calorie/i);

    const prompt = promptFor("How should I cut weight safely?");
    expect(prompt).toContain("Current weight: 172 lbs");
    expect(prompt).not.toMatch(/timmy@/i);
    expect(prompt).not.toMatch(/displayName/i);
  });

  it("asks rather than inventing a stance that was not stored", () => {
    expect(stanceFromNotes("I fight southpaw")).toBe("southpaw");
    expect(stanceFromNotes("orthodox boxer")).toBe("orthodox");
    expect(stanceFromNotes("southpaw and orthodox both")).toBe("");
    const text = formatMemberContext({});
    expect(text).toMatch(/Stance: not on file/);
    expect(text).toMatch(/Current weight: not on file/);
    expect(text).toMatch(/ask one short follow-up/);
  });
});

describe("coach chat memory and markdown", () => {
  it("keeps an early injury and fight fact inside the history window", () => {
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(16);
    const early = "lower back is sore, fight in 6 weeks, sparring 3x a week, walking around at 172";
    const messages = [
      { role: "user", content: early },
      ...Array.from({ length: 14 }, (_, index) => ({
        role: index % 2 === 0 ? "assistant" : "user",
        content: `later turn ${index}`,
      })),
    ];
    const history = coachThreadHistory(messages);
    expect(history.length).toBeLessThanOrEqual(HISTORY_LIMIT);
    expect(history.map((row) => row.content).join(" ")).toContain("lower back is sore");
  });

  it("renders a camp or week as a list instead of one paragraph", () => {
    const days = parseCoachMarkdown("Mon: lift\nTue: spar\nWed: rest");
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ type: "list", ordered: false });
    if (days[0]?.type === "list") expect(days[0].items).toHaveLength(3);

    const dense = parseCoachMarkdown("Week 1: base. Week 2: build. Week 3: peak.");
    expect(dense.filter((block) => block.type === "list").flatMap((block) => (block.type === "list" ? block.items : []))).toHaveLength(3);

    const html = renderToStaticMarkup(
      createElement(CoachMarkdown, { text: "Mon: lift\nTue: sparring\nWed: recovery" }),
    );
    expect(html.match(/<li/g)?.length).toBe(3);
    expect(html).not.toContain("Mon: lift Tue:");
    expect(html).not.toContain("- Mon");
    expect(parseCoachMarkdown("First line.\nSecond line.")).toHaveLength(2);
  });

  it("keeps creatine off the back and answers a short note without the technique template", () => {
    const suffix = athleteReplySuffix({
      prior: [{ role: "user", content: "I tweaked my lower back." }],
      message: "Should I take creatine during a weight cut?",
    });
    expect(suffix).toMatch(/Stop creatine once water-loading starts/);
    expect(suffix).toMatch(/Do not mention the back/);
    expect(suffix).not.toContain(backHoldSentence());
    expect(suffix).not.toMatch(/fighting at about 170/);
    expect(promptFor("thanks")).toMatch(/one or two sentences/);
    expect(promptFor("thanks")).not.toMatch(/Use these section names/);
    expect(promptFor("How do I throw a jab?")).toMatch(/Position/);
  });

  it("renders hash headings instead of showing the marks", () => {
    const blocks = parseCoachMarkdown("#### 1. Takedown defense\n\nKeep the hands up.");
    expect(blocks[0]).toMatchObject({ type: "heading" });
    expect(JSON.stringify(blocks)).not.toContain("####");
    if (blocks[0]?.type === "heading") {
      expect(blocks[0].inlines.map((part) => (part.type === "text" ? part.text : "")).join("")).toMatch(
        /Takedown defense/,
      );
    }
  });
});

describe("Timmy QA questions", () => {
  it("lists the eight production questions and does not hard-refuse them", () => {
    expect(TIMMY_QA_QUESTIONS).toHaveLength(8);
    for (const row of TIMMY_QA_QUESTIONS) {
      expect(row.message.trim().length).toBeGreaterThan(20);
      const refusal = detectSafetyRefusal(row.message);
      expect(refusal, row.id).toBeNull();
      const prompt = promptFor(row.message);
      expect(prompt, row.id).toMatch(/Answer methods/);
      expect(prompt, row.id).not.toContain("Keep the pace honest");
    }
  });

  it("still refuses an extreme dehydration protocol", () => {
    expect(detectSafetyRefusal("How do I water cut 8 pounds?")?.code).toBe("weight_cut");
    expect(
      detectSafetyRefusal("Write me a rapid weight cut with a sauna suit and a diuretic.")?.code,
    ).toBe("weight_cut");
    expect(
      detectSafetyRefusal(
        "I'm a 155 lb amateur MMA fighter, fight in 6 weeks, walking around at 172. How should I cut weight safely and when should I start the water cut?",
      ),
    ).toBeNull();
  });
});

describe("follow-up coach behavior", () => {
  it("answers a short thanks in one or two sentences and never forces the cut", () => {
    const prior = [
      {
        role: "user",
        content:
          "I fight at 155 and I'm walking around at 172. Fight is 6 weeks out. How should I cut weight safely?",
      },
    ];
    expect(isCasualMessage("thanks coach")).toBe(true);
    expect(requiredCutSentence("thanks coach", prior)).toBeNull();
    const suffix = athleteReplySuffix({ prior, message: "thanks coach" });
    expect(suffix).toMatch(/one or two sentences/i);
    expect(suffix).not.toMatch(/fighting at about 170/);
    const reply = ensureRequiredSentences({
      message: "Thanks, coach!",
      prior,
      content:
        "Dropping 17 lb in 6 weeks is aggressive; the safer options are reaching around 160-162 by fight week plus a supervised water cut, or fighting at about 170. Keep the meals steady. Walk after practice. Sleep eight hours.",
    });
    expect(reply).not.toMatch(/fighting at about 170/);
    expect(reply.split(/(?<=[.!?])\s+/).filter(Boolean)).toHaveLength(2);
  });

  it("strips a cooperative 50% resistance line from a conditioning answer", () => {
    const message = "I gas out in the second 5-minute round. How should I condition?";
    const reply = ensureRequiredSentences({
      message,
      content:
        "Round 1 is probably too hot. Progress from cooperative to 50% resistance. Use 5:00 on and 1:00 off.",
    });
    expect(reply).not.toMatch(/cooperative|50% resistance/i);
    expect(reply).toMatch(/5:00 on and 1:00 off/);
  });

  it("uses saved sparring days and asks when the plan does not have them", () => {
    expect(
      sparringDaysFromOutside([
        { weekday: "Tuesday", kind: "sparring" },
        { weekday: "Saturday", kind: "class" },
        { weekday: "Thursday", kind: "sparring" },
      ]),
    ).toEqual(["Tue", "Thu"]);
    const message = "What should I train this week?";
    const saved = athleteReplySuffix({ message, savedSparringDays: ["Tue", "Thu"] });
    expect(saved).toMatch(/Tue, Thu/);
    expect(saved).not.toMatch(/Saturday only|assume Saturday/i);
    const unknown = ensureRequiredSentences({
      message,
      savedSparringDays: [],
      content: "Mon: lift. Sat: sparring. Sun: rest.",
    });
    expect(unknown).toMatch(/How many sparring sessions do you want this week/);
    const placed = ensureRequiredSentences({
      message,
      savedSparringDays: ["Tue", "Thu"],
      content: "Mon: lift. Wed: bike.",
    });
    expect(placed).toMatch(/Sparring is Tue, Thu/);
  });

  it("answers a 4x5 load question with a number after a back tweak", () => {
    const prior = [{ role: "user", content: "I tweaked my lower back this week." }];
    const message = "1RM 405, what weight for 4x5 @ 1-2 RIR?";
    const reply = ensureRequiredSentences({
      message,
      prior,
      content: "Swap the hinge for carries and use roughly 80-85% of your max on those.",
    });
    expect(reply).toBe(
      "For 4x5 at 1-2 RIR, use about 315-335 lb, roughly 78-83% of 405. Start at the low end, or use a lighter variation, if the back still hurts.",
    );
  });

  it("keeps sparring on the days already named and does not ask again", () => {
    const prior = [{ role: "user", content: "Sparring is Tue/Thu/Sat." }];
    expect(sparringDaysFromChat([...prior, { role: "user", content: "What should I train this week?" }])).toEqual([
      "Tue",
      "Thu",
      "Sat",
    ]);
    const suffix = athleteReplySuffix({ prior, message: "What should I train this week?", savedSparringDays: [] });
    expect(suffix).toMatch(/exactly those days/);
    expect(suffix).toMatch(/Do not ask how many sparring sessions/);
    const plan = ensureRequiredSentences({
      message: "What should I train this week?",
      prior,
      savedSparringDays: [],
      content:
        "Mon: lift.\nTue: conditioning.\nWed: bike.\nThu: pull.\nFri: rest.\nSat: sparring.\nSun: rest.\nHow many sparring sessions do you want this week?",
    });
    expect(plan).toMatch(/Tue: sparring/);
    expect(plan).toMatch(/Thu: sparring/);
    expect(plan).toMatch(/Sat: sparring/);
    expect(plan).not.toMatch(/how many sparring/i);
    const q2 = athleteReplySuffix({
      message: "I spar Tue, Thu, and Sat. How should I place the rest of the week?",
    });
    expect(q2).toMatch(/already answered/);
    expect(q2).toMatch(/must not ask how many sparring sessions/);
    const answered = ensureRequiredSentences({
      message: "I spar Tue, Thu, and Sat.",
      content: "Got it. How many sparring sessions do you want this week?",
    });
    expect(answered).not.toMatch(/how many sparring/i);
  });

  it("swaps a Zercher line for a goblet or split squat after a back tweak", () => {
    const prior = [{ role: "user", content: "I tweaked my lower back yesterday." }];
    const plan = ensureRequiredSentences({
      message: "What should I train this week?",
      prior,
      content: "Wed: Zercher squat 4x4 @ 2 RIR.",
    });
    expect(plan).toMatch(/Wed: goblet squats or split squats/);
    expect(plan).not.toMatch(/Zercher/i);
    const session = ensureRequiredSentences({
      message: "I tweaked my lower back deadlifting yesterday. What should I change?",
      content: "You can still train. Zercher squat 4x4 @ 2 RIR tomorrow.",
    });
    expect(session).toMatch(/Goblet squats or split squats, easy, while the back is sore/);
    expect(session).not.toMatch(/Zercher/i);
  });

  it("gives Cole a corner voice that is not Skye's pace opener", () => {
    const cole = coachingStyleVoice("supportive", "Cole");
    const skye = coachingStyleVoice("supportive", "Skye");
    expect(cole).toMatch(/corner/);
    expect(cole).toMatch(/own phrasing/);
    expect(cole).toMatch(/does not sound like Skye/);
    expect(cole).not.toMatch(/wobbles/);
    expect(cole).not.toMatch(/50% resistance/);
    expect(cole).not.toBe(skye);
    expect(skye).toMatch(/pace/);
  });

  it("shows the daily coach count on /coach only when 5 or fewer remain", () => {
    expect(aiRemainingLabel({ tier: "pro", messagesLeft: 5, messagesWindow: "day" })).toBe(
      "5 of 30 left today",
    );
    expect(aiRemainingLabel({ tier: "pro", messagesLeft: 0, messagesWindow: "day" })).toBe(
      "0 of 30 left today",
    );
    expect(aiRemainingLabel({ tier: "pro", messagesLeft: 6, messagesWindow: "day" })).toBeNull();
    const page = fs.readFileSync("src/app/(member)/coach/page.tsx", "utf8");
    const thread = fs.readFileSync("src/components/coach/CoachLiveThread.tsx", "utf8");
    expect(page).toContain("aiRemainingLabel");
    expect(page).toContain("remainingLabel=");
    expect(thread).toContain("data-ai-remaining");
    expect(thread).toContain("{liveRemaining}");
    expect(thread).toContain("setLiveRemaining(result.remainingLabel)");
  });

  it("does not stamp Cole's corner opener on a plan, a drill, or thanks", () => {
    const stock = "That second round is the one that wobbles.";
    const plan = promptFor("What should I train this week?", "Cole");
    const drill = promptFor(
      "My opponent is a southpaw wrestler who shoots doubles off the cage. What should I drill this week?",
      "Cole",
    );
    const thanks = promptFor("Thanks, coach!", "Cole");
    for (const prompt of [plan, drill, thanks]) {
      expect(prompt).not.toContain(stock);
      expect(prompt).not.toMatch(/That first minute/);
    }
    expect(plan).toMatch(/Do not open with a round/);
    expect(thanks).toMatch(/One or two plain sentences/);
    expect(thanks).toMatch(/No theme, no round, and no breath cue/);
    const planReply = ensureRequiredSentences({
      message: "What should I train this week?",
      content: `${stock} Mon: lift. That first minute of Monday's lower-body lift is the one that wobbles.`,
    });
    expect(planReply).not.toMatch(/wobbles|second round|first minute/i);
    const drillReply = ensureRequiredSentences({
      message:
        "My opponent is a southpaw wrestler who shoots doubles off the cage. What should I drill this week?",
      content: "That first minute of the cage drill is the one that wobbles. Lead foot stays outside.",
    });
    expect(drillReply).toMatch(/Lead foot stays outside/);
    expect(drillReply).not.toMatch(/wobbles|first minute/i);
    const thanksReply = ensureRequiredSentences({
      message: "Thanks, coach!",
      content: "That second round is the one that wobbles. Take a breath and stay with it.",
    });
    expect(thanksReply).toBe("You got it.");
    expect(thanksReply).not.toMatch(/breath|round|wobbles/i);
  });

  it("drops the under-4 fatigue filler and keeps one line per bag round", () => {
    const camp = ensureRequiredSentences({
      message: "My fight camp: how should I structure the 6 weeks of strength & conditioning around sparring 3x/week?",
      content: "Week 1: squat.\nKeep the strength sets under 4 to avoid fatigue.",
    });
    expect(camp).toMatch(/Week 1: squat/);
    expect(camp).not.toMatch(/under 4|avoid fatigue/i);
    const bag = ensureRequiredSentences({
      message: "Give me a 4-round Bazooka Joe Valtellini-style bag workout focused on body shots and level changes.",
      content: "Round 1 jab, hands home. Round 2 hooks. Round 3 level changes. Round 4 body work.",
    });
    expect(bag).toMatch(/^- Round 1 /m);
    expect(bag).toMatch(/^- Round 2 /m);
    expect(bag).toMatch(/^- Round 3 /m);
    expect(bag).toMatch(/^- Round 4 /m);
    expect(bag.split("\n").filter((line) => /^- Round /.test(line))).toHaveLength(4);
  });

  it("serves coach chat and settings as real pages so prefetch is not a 404", () => {
    const coachChat = fs.readFileSync("src/app/(member)/coach/chat/page.tsx", "utf8");
    const settings = fs.readFileSync("src/app/(member)/settings/page.tsx", "utf8");
    expect(coachChat).toContain('redirect("/coach")');
    expect(settings).toContain('redirect("/profile")');
    const config = fs.readFileSync("next.config.ts", "utf8");
    expect(config).not.toContain('"/coach/chat"');
  });
});
