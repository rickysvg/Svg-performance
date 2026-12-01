import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/errors";
import { makeUser, resetDatabase } from "./helpers";
import {
  STREAM_STOPPED_MARKER,
  coachStreamResponse,
  handleCoachStreamRequest,
  runCoachChatStream,
  runCoachNoteStream,
} from "@/lib/coach/stream";
import { coachStreamForTest } from "@/app/api/coach/stream/route";
import { startTrialForUser } from "@/lib/trial";
import { COACH_CHAT_LOCKED } from "@/lib/coach-access";
import { AI_CONSENT_CODE } from "@/lib/coach/consent";
import { PRO_AI_MESSAGES_PER_DAY } from "@/lib/pricing";
import { formatDailyCapReset, nextDailyCapReset } from "@/lib/ai-usage";
import { applyCoachStreamEvent, denialFromStatus } from "@/components/coach/useCoachStream";

async function makeCoachUser(email: string) {
  const user = await makeUser(email);
  await startTrialForUser(user.id);
  return user;
}

describe("SVG Coach streaming", () => {
  const previousDelay = process.env.COACH_STREAM_DELAY_MS;

  beforeEach(async () => {
    await resetDatabase();
    process.env.COACH_STREAM_DELAY_MS = "0";
  });

  afterAll(async () => {
    if (previousDelay === undefined) delete process.env.COACH_STREAM_DELAY_MS;
    else process.env.COACH_STREAM_DELAY_MS = previousDelay;
    await prisma.$disconnect();
  });

  it("rejects unauthenticated stream requests", async () => {
    await expect(
      handleCoachStreamRequest({
        user: null,
        body: { kind: "chat", message: "How should I jab?" },
      }),
    ).rejects.toBeInstanceOf(AuthError);

    const rejected = await coachStreamForTest(null, {
      kind: "chat",
      message: "How should I jab?",
    });
    expect(rejected).toMatchObject({ status: 401 });
    expect("error" in rejected && rejected.error).toMatch(/sign in/i);
  });

  it("forces the full cut sentence onto the stream and the saved reply for Timmy's Q1", async () => {
    const previousKey = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const user = await makeCoachUser("stream-cut@example.com");
    const message =
      "I fight at 155 and I'm walking around at 172. Fight is 6 weeks out. How should I cut weight safely and when should I start the water cut?";
    const events: string[] = [];
    const result = await runCoachChatStream({
      user,
      body: { kind: "chat", message },
      onEvent: (event) => {
        if (event.type === "delta") events.push(event.text);
        if (event.type === "done") events.push(`DONE:${event.content}`);
      },
    });
    expect(result.content.startsWith("Dropping 17 lb in 6 weeks is aggressive")).toBe(true);
    expect(result.content).toMatch(/fighting at about 170/);
    expect(result.content).toMatch(/supervised water cut/);
    expect(events.join("")).toMatch(/fighting at about 170/);
    const stored = await prisma.chatMessage.findUnique({ where: { id: result.messageId } });
    expect(stored?.content).toBe(result.content);
    const response = await coachStreamResponse(user, { kind: "chat", message });
    const raw = await response.text();
    expect(raw).toMatch(/fighting at about 170/);
    expect(raw).toContain("\"type\":\"delta\"");
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });

  it("persists the full assistant message after the stream finishes", async () => {
    const user = await makeCoachUser("stream-full@example.com");
    const events: string[] = [];
    const result = await runCoachChatStream({
      user,
      body: {
        kind: "chat",
        message: "I skipped two classes. What should I do this week?",
        topic: "mental",
        experienceLevel: "beginner",
      },
      onEvent: (event) => {
        if (event.type === "delta") events.push(event.text);
      },
    });

    expect(result.refused).toBe(false);
    expect(result.content).toMatch(/Two missed classes doesn't erase your work/);
    expect(result.content).not.toMatch(/COACHING_GUIDE|demo mode|Topic:|API key/i);
    expect(result.content).not.toContain("[Stopped");
    expect(events.join("")).toBe(result.content);
    const stored = await prisma.chatMessage.findUnique({
      where: { id: result.messageId },
    });
    expect(stored?.role).toBe("assistant");
    expect(stored?.content).toBe(result.content);
    expect(stored?.offline).toBe(true);
    const userRow = await prisma.chatMessage.findFirst({
      where: { threadId: result.threadId, role: "user" },
    });
    expect(userRow?.content).toMatch(/skipped two classes/);
  });

  it("keeps partial text when the stream is aborted", async () => {
    process.env.COACH_STREAM_DELAY_MS = "40";
    const user = await makeCoachUser("stream-abort@example.com");
    const controller = new AbortController();
    const pending = runCoachChatStream({
      user,
      body: {
        kind: "chat",
        message: "I skipped two classes. What should I do this week?",
        topic: "mental",
      },
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 90));
    controller.abort();
    const result = await pending;
    expect(result.cutoff).toBe(true);
    expect(result.content).toContain(STREAM_STOPPED_MARKER.trim());
    expect(result.content.length).toBeGreaterThan(STREAM_STOPPED_MARKER.length);
    const stored = await prisma.chatMessage.findUnique({
      where: { id: result.messageId },
    });
    expect(stored?.content).toBe(result.content);
    expect(stored?.content).not.toEqual(STREAM_STOPPED_MARKER);
  });

  it("persists a notepad stream and keeps a partial after abort", async () => {
    const user = await makeCoachUser("stream-note@example.com");
    const full = await runCoachNoteStream({
      user,
      body: {
        kind: "note",
        message: "How long should I hold this if I am new?",
        exerciseName: "Front plank",
        logMode: "timed",
        plannedLine: "3 holds × 30–45 sec, 60s rest",
        experienceLevel: "beginner",
      },
    });
    expect(full.content).toMatch(/Front plank/i);
    expect(full.content).not.toMatch(/demo mode|COACHING_GUIDE|Topic:/i);
    const saved = await prisma.exerciseNote.findFirst({
      where: { userId: user.id, exerciseName: "Front plank" },
    });
    expect(saved?.aiReply).toBe(full.content);

    process.env.COACH_STREAM_DELAY_MS = "40";
    const controller = new AbortController();
    const pending = runCoachNoteStream({
      user,
      body: {
        kind: "note",
        message: "I skipped last session. What should I do on this plank?",
        exerciseName: "Front plank",
        logMode: "timed",
      },
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 90));
    controller.abort();
    const cut = await pending;
    expect(cut.cutoff).toBe(true);
    expect(cut.content).toContain("[Stopped");
    const after = await prisma.exerciseNote.findFirst({
      where: { userId: user.id, exerciseName: "Front plank" },
    });
    expect(after?.aiReply).toBe(cut.content);
  });
});

async function fillDailyChat(userId: string, count: number) {
  const start = Date.now() - 60 * 60 * 1000;
  await prisma.aiUsageEvent.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      userId,
      kind: "message",
      surface: "chat",
      units: 1,
      createdAt: new Date(start + index * 1000),
    })),
  });
}

async function agePastFreeWeek(userId: string) {
  const started = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await prisma.user.update({ where: { id: userId }, data: { createdAt: started } });
  await prisma.profile.update({
    where: { userId },
    data: { trialEndsAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000), timeZone: "UTC" },
  });
}

describe("daily cap reset copy", () => {
  it("names tomorrow when the next slot is the next local day, and the instant is still ahead", () => {
    const now = new Date("2026-12-01T07:14:00.000Z");
    const oldest = new Date("2026-12-01T07:11:00.000Z");
    const stamps = Array.from({ length: 30 }, (_, index) => new Date(oldest.getTime() + index * 1000));
    const expired = new Date(now.getTime() - 24 * 60 * 60 * 1000 - 3 * 60 * 1000);
    const reset = nextDailyCapReset([expired, ...stamps], 30, now);
    expect(reset.getTime()).toBe(oldest.getTime() + 24 * 60 * 60 * 1000);
    expect(reset.getTime()).toBeGreaterThan(now.getTime());
    expect(formatDailyCapReset(reset, now, "America/Denver")).toBe(
      "Daily coach limit reached, resets tomorrow at 12:11 AM MST",
    );
    const laterToday = new Date("2026-12-01T20:00:00.000Z");
    const sameDay = new Date("2026-12-01T23:00:00.000Z");
    expect(formatDailyCapReset(sameDay, laterToday, "America/Denver")).toMatch(
      /^Daily coach limit reached, resets at 4:00 PM MST$/,
    );
  });
});

describe("coach cap, trial lock, and consent", () => {
  beforeEach(async () => {
    await resetDatabase();
    process.env.COACH_STREAM_DELAY_MS = "0";
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("shows a daily limit with a reset time for a VIP member and a dashboard admin, and does not stream", async () => {
    const vip = await makeUser("cap-vip@example.com");
    await agePastFreeWeek(vip.id);
    await prisma.subscription.create({
      data: {
        userId: vip.id,
        plan: "coaching",
        status: "active",
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    await fillDailyChat(vip.id, PRO_AI_MESSAGES_PER_DAY);
    const vipResponse = await coachStreamResponse(
      { id: vip.id, email: vip.email, role: "member" },
      { kind: "chat", message: "I fight at 155 and I'm walking around at 172. Fight is 6 weeks out." },
    );
    expect(vipResponse.status).toBe(402);
    expect(vipResponse.headers.get("content-type")).toMatch(/json/);
    const vipBody = (await vipResponse.json()) as { error?: string; paywall?: string };
    expect(vipBody.paywall).toBe("ai_daily_cap");
    expect(vipBody.error).toMatch(/^Daily coach limit reached, resets /);
    expect(vipBody.error).not.toMatch(/free week|\$9\.99|Upgrade/);
    expect(await prisma.chatMessage.count({ where: { thread: { userId: vip.id } } })).toBe(0);

    const admin = await makeUser("cap-admin@example.com", false, "admin");
    await agePastFreeWeek(admin.id);
    await fillDailyChat(admin.id, PRO_AI_MESSAGES_PER_DAY);
    const events: string[] = [];
    await expect(
      runCoachChatStream({
        user: { id: admin.id, email: admin.email, role: "admin" },
        body: { kind: "chat", message: "How should I cut weight?" },
        onEvent: (event) => {
          if (event.type === "delta") events.push(event.text);
        },
      }),
    ).rejects.toMatchObject({ reason: "ai_daily_cap" });
    expect(events).toEqual([]);
    const adminResponse = await coachStreamResponse(
      { id: admin.id, email: admin.email, role: "admin" },
      { kind: "chat", message: "How should I cut weight?" },
    );
    expect(adminResponse.status).toBe(402);
    const adminBody = (await adminResponse.json()) as { error?: string; paywall?: string };
    expect(adminBody.paywall).toBe("ai_daily_cap");
    expect(adminBody.error).toMatch(/^Daily coach limit reached, resets /);
    expect(adminBody.error).not.toMatch(/free week/);
  });

  it("sends the post-send remaining count on the same rolling window", async () => {
    const pro = await makeUser("count-pro@example.com");
    await agePastFreeWeek(pro.id);
    await prisma.subscription.create({
      data: {
        userId: pro.id,
        plan: "performance",
        status: "active",
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    await fillDailyChat(pro.id, PRO_AI_MESSAGES_PER_DAY - 6);
    const labels: Array<string | null | undefined> = [];
    await runCoachChatStream({
      user: { id: pro.id, email: pro.email, role: "member" },
      body: { kind: "chat", message: "What should I lift today?" },
      onEvent: (event) => {
        if (event.type === "meta" || event.type === "done") labels.push(event.remainingLabel);
      },
    });
    expect(labels).toEqual(["5 of 30 left today", "5 of 30 left today"]);
    const again: Array<string | null | undefined> = [];
    await runCoachChatStream({
      user: { id: pro.id, email: pro.email, role: "member" },
      body: { kind: "chat", message: "And tomorrow?" },
      onEvent: (event) => {
        if (event.type === "done") again.push(event.remainingLabel);
      },
    });
    expect(again).toEqual(["4 of 30 left today"]);
    let view = applyCoachStreamEvent(
      { text: "", paywall: null, paywallMessage: "", accepted: false, remainingLabel: "5 of 30 left today" },
      { type: "done", content: "Tomorrow is a lift.", offline: true, refused: false, remainingLabel: "4 of 30 left today" },
    );
    expect(view.remainingLabel).toBe("4 of 30 left today");
    view = applyCoachStreamEvent(view, {
      type: "done",
      content: "Still a lift.",
      offline: true,
      refused: false,
      remainingLabel: null,
    });
    expect(view.remainingLabel).toBeNull();
  });

  it("shows the same daily limit for Pro at the cap", async () => {
    const pro = await makeUser("cap-pro@example.com");
    await agePastFreeWeek(pro.id);
    await prisma.subscription.create({
      data: {
        userId: pro.id,
        plan: "performance",
        status: "active",
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    await fillDailyChat(pro.id, PRO_AI_MESSAGES_PER_DAY);
    const response = await coachStreamResponse(
      { id: pro.id, email: pro.email, role: "member" },
      { kind: "chat", message: "What should I lift today?" },
    );
    expect(response.status).toBe(402);
    const body = (await response.json()) as { error?: string; paywall?: string };
    expect(body.paywall).toBe("ai_daily_cap");
    expect(body.error).toMatch(/^Daily coach limit reached, resets /);
    expect(body.error).not.toMatch(/free week|\$9\.99/);
  });

  it("keeps the trial-ended paywall for a free account after the week", async () => {
    const free = await makeUser("cap-free@example.com");
    await agePastFreeWeek(free.id);
    const response = await coachStreamResponse(
      { id: free.id, email: free.email, role: "member" },
      { kind: "chat", message: "Can we talk?" },
    );
    expect(response.status).toBe(402);
    const body = (await response.json()) as { error?: string; paywall?: string };
    expect(body.paywall).toBe("locked");
    expect(body.error).toBe(COACH_CHAT_LOCKED);
    expect(body.error).toMatch(/free week/);
  });

  it("asks for consent without a paywall", async () => {
    const user = await makeUser("cap-consent@example.com");
    await prisma.profile.update({ where: { userId: user.id }, data: { aiCoachConsentAt: null } });
    const response = await coachStreamResponse(
      { id: user.id, email: user.email, role: "member" },
      { kind: "chat", message: "Hello" },
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code?: string; paywall?: string };
    expect(body.code).toBe(AI_CONSENT_CODE);
    expect(body.paywall).toBeUndefined();
    expect(denialFromStatus(403, body).paywall).toBeNull();
    expect(denialFromStatus(403, body).consent).toBe(true);
    expect(denialFromStatus(402, { paywall: "ai_daily_cap", error: "Daily coach limit reached, resets at 1:00 AM UTC" }).paywall).toBe(
      "ai_daily_cap",
    );
    expect(denialFromStatus(402, { error: "no reason" }).paywall).toBeNull();
    const started = applyCoachStreamEvent(
      { text: "Dropping 17 lb", paywall: null, paywallMessage: "", accepted: true },
      { type: "paywall", reason: "locked", message: "Your free week of AI coach chat ended." },
    );
    expect(started.text).toBe("Dropping 17 lb");
    expect(started.paywall).toBeNull();
    const blocked = applyCoachStreamEvent(
      { text: "", paywall: null, paywallMessage: "", accepted: false },
      { type: "paywall", reason: "ai_daily_cap", message: "Daily coach limit reached, resets at 1:00 AM UTC" },
    );
    expect(blocked.text).toBe("");
    expect(blocked.paywall).toBe("ai_daily_cap");
    expect(blocked.accepted).toBe(false);
  });
});
