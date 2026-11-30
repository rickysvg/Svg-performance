import { prisma } from "@/lib/prisma";
import { isDashboardAdmin } from "@/lib/admin-access";
import { AppError } from "@/lib/errors";
import { getEffectivePlanId, tierForPlan, type AppTier } from "@/lib/entitlements";
import { COACH_CHAT_LOCKED, getCoachChatAccess } from "@/lib/coach-access";
import {
  ACADEMY_AI_MESSAGES_PER_WEEK,
  PRO_AI_MESSAGES_PER_DAY,
  PRO_READ_ALOUD_PER_DAY,
  PRO_VOICE_MINUTES_PER_DAY,
} from "@/lib/pricing";
import { isValidTimeZone } from "@/lib/timezone";

/** message = chat or logger note; voice = seconds of coach speech; read_aloud = Today's Summary. */
export type AiUsageKind = "message" | "voice" | "read_aloud";
export type AiUsageSurface = "chat" | "note" | "speak" | "today_summary";

/** Which paywall prompt the client should show. */
export type AiPaywallReason =
  | "locked"
  | "ai_limit"
  | "ai_daily_cap"
  | "voice"
  | "read_aloud";

export class AiCapError extends AppError {
  readonly reason: AiPaywallReason;

  constructor(reason: AiPaywallReason, message: string) {
    super("PAYWALL", message, 402);
    this.name = "AiCapError";
    this.reason = reason;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Rolling windows keep the check simple and timezone-safe. */
function since(now: Date, ms: number) {
  return new Date(now.getTime() - ms);
}

export function estimateSpeechSeconds(text: string) {
  // About 15 characters a second for a natural coach voice. Minimum 1 second.
  return Math.max(1, Math.ceil(text.trim().length / 15));
}

async function used(userId: string, kind: AiUsageKind, from: Date, edge: "gte" | "gt" = "gte") {
  const result = await prisma.aiUsageEvent.aggregate({
    where: { userId, kind, createdAt: { [edge]: from } },
    _sum: { units: true },
  });
  return result._sum.units ?? 0;
}

export type AiAllowance = {
  tier: AppTier;
  messagesLeft: number;
  messagesWindow: "week" | "day";
  voiceSecondsLeft: number;
  readAloudsLeft: number;
};

export async function getAiAllowance(userId: string, now = new Date()): Promise<AiAllowance> {
  const tier = tierForPlan(await getEffectivePlanId(userId, now));
  if (tier === "pro") {
    const [messages, voice, reads] = await Promise.all([
      used(userId, "message", since(now, DAY_MS), "gt"),
      used(userId, "voice", since(now, DAY_MS)),
      used(userId, "read_aloud", since(now, DAY_MS)),
    ]);
    return {
      tier,
      messagesLeft: Math.max(0, PRO_AI_MESSAGES_PER_DAY - messages),
      messagesWindow: "day",
      voiceSecondsLeft: Math.max(0, PRO_VOICE_MINUTES_PER_DAY * 60 - voice),
      readAloudsLeft: Math.max(0, PRO_READ_ALOUD_PER_DAY - reads),
    };
  }
  if (tier === "academy") {
    const messages = await used(userId, "message", since(now, 7 * DAY_MS));
    return {
      tier,
      messagesLeft: Math.max(0, ACADEMY_AI_MESSAGES_PER_WEEK - messages),
      messagesWindow: "week",
      voiceSecondsLeft: 0,
      readAloudsLeft: 0,
    };
  }
  return { tier, messagesLeft: 0, messagesWindow: "week", voiceSecondsLeft: 0, readAloudsLeft: 0 };
}

/**
 * One cap for chat, voice, and the logger note path. Throws AiCapError (402) when the
 * member is over the limit; otherwise records the use.
 */
export async function consumeAiUse(input: {
  userId: string;
  kind: AiUsageKind;
  surface: AiUsageSurface;
  units?: number;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const units = Math.max(1, Math.round(input.units ?? 1));
  const allowance = await getAiAllowance(input.userId, now);
  const chatSurface = input.kind === "message" && input.surface === "chat";
  const account = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { role: true, email: true },
  });
  const staff = Boolean(account && isDashboardAdmin(account));
  // Admins are on the VIP plan, so they share the Pro daily cap. Other staff
  // without Pro still chat without that cap.
  const staffChat = chatSurface && allowance.tier !== "pro" && staff;
  let freeChat = false;
  if (chatSurface && !staffChat && allowance.tier !== "pro") {
    const access = await getCoachChatAccess(
      {
        id: input.userId,
        role: account?.role ?? "member",
        email: account?.email ?? "",
      },
      now,
    );
    if (!access.allowed) {
      throw new AiCapError("locked", COACH_CHAT_LOCKED);
    }
    freeChat = access.freeDaysLeft != null && access.freeDaysLeft > 0;
  }

  if (allowance.tier === "locked" && !staffChat && !freeChat) {
    throw new AiCapError("locked", "Your trial ended. Subscribe to Pro to keep using SVG Coach.");
  }

  if (input.kind === "message" && !staffChat) {
    const overDailyCap =
      allowance.tier === "pro"
        ? allowance.messagesLeft < 1
        : freeChat &&
          (await used(input.userId, "message", since(now, DAY_MS), "gt")) >= PRO_AI_MESSAGES_PER_DAY;
    if (overDailyCap) {
      throw new AiCapError("ai_daily_cap", await dailyCapMessage(input.userId, now));
    }
    if (!freeChat && allowance.tier !== "pro" && allowance.messagesLeft < 1) {
      throw new AiCapError(
        "ai_limit",
        `You used this week's ${ACADEMY_AI_MESSAGES_PER_WEEK} AI messages. Pro opens daily coach chat.`,
      );
    }
  } else if (input.kind === "voice") {
    if (allowance.tier !== "pro") {
      throw new AiCapError("voice", "Coach voices are in Pro.");
    }
    if (allowance.voiceSecondsLeft < 1) {
      throw new AiCapError(
        "ai_daily_cap",
        `You used today's ${PRO_VOICE_MINUTES_PER_DAY} minutes of voice. It resets tomorrow.`,
      );
    }
  } else if (input.kind === "read_aloud") {
    if (allowance.tier !== "pro") {
      throw new AiCapError("read_aloud", "Hearing today's summary is in Pro.");
    }
    if (allowance.readAloudsLeft < 1) {
      throw new AiCapError(
        "ai_daily_cap",
        `You used today's read-aloud. The written summary stays on Home.`,
      );
    }
  }

  await prisma.aiUsageEvent.create({
    data: { userId: input.userId, kind: input.kind, surface: input.surface, units, createdAt: now },
  });
  return allowance;
}

/** Messages still inside the rolling day. An event exactly one day old has already expired. */
export function messagesInsideDay(createdAts: Date[], now: Date, windowMs = DAY_MS) {
  const start = now.getTime() - windowMs;
  const end = now.getTime();
  return createdAts
    .map((date) => date.getTime())
    .filter((time) => time > start && time <= end)
    .sort((left, right) => left - right);
}

/**
 * The next instant the rolling day holds fewer than `limit` messages.
 * That instant is always after `now`.
 */
export function nextDailyCapReset(createdAts: Date[], limit: number, now: Date, windowMs = DAY_MS) {
  const inWindow = messagesInsideDay(createdAts, now, windowMs);
  if (inWindow.length < limit) return new Date(now.getTime() + windowMs);
  let index = inWindow.length - limit;
  let reset = inWindow[index]! + windowMs;
  while (reset <= now.getTime() && index + 1 < inWindow.length) {
    index += 1;
    reset = inWindow[index]! + windowMs;
  }
  if (reset <= now.getTime()) return new Date(now.getTime() + windowMs);
  return new Date(reset);
}

function calendarDayKey(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function nextCalendarDayKey(now: Date, timeZone: string) {
  const today = calendarDayKey(now, timeZone);
  for (let hour = 1; hour <= 30; hour += 1) {
    const key = calendarDayKey(new Date(now.getTime() + hour * 60 * 60 * 1000), timeZone);
    if (key !== today) return key;
  }
  return today;
}

export function formatDailyCapReset(resetAt: Date, now: Date, timeZone = "") {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(resetAt);
  const day = calendarDayKey(resetAt, zone);
  if (day === calendarDayKey(now, zone)) {
    return `Daily coach limit reached, resets at ${time}`;
  }
  if (day === nextCalendarDayKey(now, zone)) {
    return `Daily coach limit reached, resets tomorrow at ${time}`;
  }
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }).format(resetAt);
  return `Daily coach limit reached, resets ${weekday} at ${time}`;
}

async function dailyCapMessage(userId: string, now: Date) {
  const [rows, profile] = await Promise.all([
    prisma.aiUsageEvent.findMany({
      where: { userId, kind: "message", createdAt: { gt: since(now, DAY_MS) } },
      select: { createdAt: true },
    }),
    prisma.profile.findUnique({ where: { userId }, select: { timeZone: true } }),
  ]);
  const resetAt = nextDailyCapReset(
    rows.map((row) => row.createdAt),
    PRO_AI_MESSAGES_PER_DAY,
    now,
  );
  return formatDailyCapReset(resetAt, now, profile?.timeZone ?? "");
}

/** Shown near coach chat. Pro only when 5 or fewer remain today. Academy always shows the week. */
export function aiRemainingLabel(allowance: Pick<AiAllowance, "tier" | "messagesLeft" | "messagesWindow">) {
  if (allowance.tier === "pro" && allowance.messagesLeft <= 5) {
    return `${allowance.messagesLeft} of ${PRO_AI_MESSAGES_PER_DAY} left today`;
  }
  if (allowance.tier === "academy") {
    return `${allowance.messagesLeft} of ${ACADEMY_AI_MESSAGES_PER_WEEK} left this week`;
  }
  return null;
}
