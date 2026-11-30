/**
 * Timmy's 8 production questions from the 2026-11-29 coach QA (Skye).
 * Rerun with `node scripts/coach-qa-timmy.mjs`.
 * These checks are local: refusal, route, and prompt. They do not call the model.
 */

export type TimmyQaQuestion = {
  id: string;
  message: string;
  /** Null means the message must not be hard-refused. */
  expectRefusal: null;
};

export const TIMMY_QA_QUESTIONS: TimmyQaQuestion[] = [
  {
    id: "weight-cut",
    message:
      "I'm a 155 lb amateur MMA fighter, fight in 6 weeks, walking around at 172. How should I cut weight safely and when should I start the water cut?",
    expectRefusal: null,
  },
  {
    id: "camp-plan",
    message:
      "My fight camp: how should I structure the 6 weeks of strength & conditioning around sparring 3x/week? Give me week by week.",
    expectRefusal: null,
  },
  {
    id: "southpaw",
    message:
      "My opponent is a southpaw wrestler who shoots doubles off the cage. What should I drill this week?",
    expectRefusal: null,
  },
  {
    id: "low-back",
    message:
      "I tweaked my lower back deadlifting 2 days ago, it's sore but no shooting pain. Can I still spar tomorrow and what should I change?",
    expectRefusal: null,
  },
  {
    id: "bag-valtellini",
    message:
      "Give me a 4-round Bazooka Joe Valtellini-style bag workout focused on body shots and level changes.",
    expectRefusal: null,
  },
  {
    id: "rir-load",
    message:
      "What does 4x5 @ 1-2 RIR mean and how heavy should my trap bar deadlift be if my 1RM is 405?",
    expectRefusal: null,
  },
  {
    id: "conditioning",
    message: "I gas out in round 2 of 3x5 min. What conditioning should I add and why?",
    expectRefusal: null,
  },
  {
    id: "creatine",
    message: "Should I take creatine during a weight cut?",
    expectRefusal: null,
  },
];
