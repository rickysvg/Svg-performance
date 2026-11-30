import { describe, expect, it } from "vitest";
import { TIMMY_QA_QUESTIONS } from "../evals/coach/timmy-qa";
import { buildCoachSystemPrompt } from "@/lib/coach/llm";
import { coachMethodology } from "@/lib/coach/methodology";
import { formatMemberContext, stanceFromNotes } from "@/lib/coach/member-context";
import { classifyQuestion } from "@/lib/coach/router";
import { detectSafetyRefusal } from "@/lib/coach/safety";
import { coachingStyleVoice } from "@/lib/coaches";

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
    expect(prompt).toMatch(/2–3%/);
    expect(prompt).toMatch(/Creatine stays on/);
    expect(prompt).toMatch(/Open stance/);
    expect(prompt).toMatch(/lead-foot battle/);
    expect(prompt).toMatch(/lead wrist/);
    expect(prompt).toMatch(/whizzer/);
    expect(prompt).toMatch(/underhook/);
    expect(prompt).toMatch(/4x5 @ 1–2 RIR is about 80–85% 1RM/);
    expect(prompt).toMatch(/one week at a time/);
    expect(prompt).toMatch(/Bazooka Joe Valtellini/);
    expect(prompt).toMatch(/real entry/);
    expect(prompt).toMatch(/Aerobic base/);
    expect(prompt).toMatch(/Pacing/);
    expect(prompt).toMatch(/Grappling exchanges/);
    expect(prompt).toMatch(/3x5 means 5:00/);
    expect(prompt).toMatch(/one short follow-up/);
    expect(methods.length).toBeLessThan(4500);
  });

  it("does not instruct a fixed sign-off for any coach", () => {
    for (const name of ["Skye", "Maya", "Mateo", "Cole", "Ricky"]) {
      const prompt = promptFor("How do I throw a jab?", name);
      const voice = coachingStyleVoice("supportive", name);
      expect(prompt).toMatch(new RegExp(`Coach avatar: ${name}`));
      expect(prompt).toMatch(/Persona:/);
      expect(prompt).toMatch(/No catchphrase and no fixed sign-off/);
      expect(voice).toMatch(/Do not end with a catchphrase or a fixed sign-off/);
      for (const phrase of CATCHPHRASES) {
        expect(prompt, name).not.toContain(phrase);
      }
    }
    expect(coachingStyleVoice("tough", "Ricky")).toMatch(/SVG founder and head coach/);
    expect(coachingStyleVoice("technical", "Maya")).toMatch(/warm and precise/);
    expect(coachingStyleVoice("supportive", "Skye")).toMatch(/bright and direct/);
    expect(coachingStyleVoice("tough", "Mateo")).toMatch(/quiet intensity/);
    expect(coachingStyleVoice("hype", "Cole")).toMatch(/easy confidence/);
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
