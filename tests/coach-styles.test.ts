import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoachBubble } from "@/components/coach/CoachLiveThread";
import { buildCoachSystemPrompt } from "@/lib/coach/llm";
import { classifyQuestion } from "@/lib/coach/router";
import { STYLE_LIMITS, styleInstructions } from "@/lib/coach/styles";

const CAGE_Q = "When on cage can i use elbow against there jaw as a frame?";
const lane = { topic: "martial_art", art: "mma" };

describe("coach answer styles", () => {
  it("builds a technique prompt for the incident question", () => {
    const route = classifyQuestion(CAGE_Q, lane);
    const prompt = buildCoachSystemPrompt({
      topic: lane.topic,
      art: lane.art,
      route,
      ownSummary: "x",
    });
    expect(prompt).toMatch(/Position/);
    expect(prompt).toMatch(/Mechanics/);
    expect(prompt).toMatch(/Common mistakes/);
    expect(prompt).toMatch(/Drill/);
    expect(prompt).toMatch(/Rules check/);
    expect(prompt).toMatch(/check your commission/i);
    expect(prompt).toMatch(/MMA/);
    expect(prompt).not.toMatch(/Give one or two technical cues/);
    expect(styleInstructions(route, lane)).toMatch(/Rules check/);
  });

  it("caps tokens by question type", () => {
    expect(STYLE_LIMITS.technique.maxTokens).toBe(1000);
    expect(STYLE_LIMITS.rules.maxTokens).toBe(600);
    expect(STYLE_LIMITS.programming.maxTokens).toBe(1400);
    expect(STYLE_LIMITS.nutrition.maxTokens).toBe(800);
    expect(STYLE_LIMITS.mindset.maxTokens).toBe(550);
    expect(STYLE_LIMITS.fight_iq.maxTokens).toBe(800);
    expect(STYLE_LIMITS.injury.maxTokens).toBe(450);
    expect(STYLE_LIMITS.general.maxTokens).toBe(700);
  });

  it("shows a quick answer note on offline bubbles only", () => {
    const offline = renderToStaticMarkup(
      createElement(CoachBubble, {
        speaker: "assistant",
        content: "Frame the jaw.",
        offline: true,
        viewerRole: "member",
      }),
    );
    expect(offline).toContain("quick answer");
    expect(offline).not.toMatch(/unavailable right now/i);
    expect(offline).not.toMatch(/API key|OPENAI|no_key/i);

    const live = renderToStaticMarkup(
      createElement(CoachBubble, {
        speaker: "assistant",
        content: "Frame the jaw.",
        offline: false,
        viewerRole: "member",
      }),
    );
    expect(live).not.toContain("quick answer");
    expect(live).not.toMatch(/unavailable right now/i);
  });

  it("hides the fallback reason from members and admins", () => {
    const member = renderToStaticMarkup(
      createElement(CoachBubble, {
        speaker: "assistant",
        content: "Frame the jaw.",
        offline: true,
        fallbackReason: "no_key",
        viewerRole: "member",
      }),
    );
    expect(member).toContain("quick answer");
    expect(member).not.toContain("no_key");

    const admin = renderToStaticMarkup(
      createElement(CoachBubble, {
        speaker: "assistant",
        content: "Frame the jaw.",
        offline: true,
        fallbackReason: "no_key",
        viewerRole: "admin",
      }),
    );
    expect(admin).toContain("quick answer");
    expect(admin).not.toContain("no_key");
    expect(admin).not.toMatch(/unavailable right now/i);
  });
});
