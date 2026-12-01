import { prisma } from "@/lib/prisma";
import { AppError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { detectSafetyRefusal, logCoachRefusal } from "@/lib/coach/safety";
import { loadMemberContext } from "@/lib/coach/member-context";
import { EMPTY_COACH_FALLBACK } from "@/lib/coach/offline";
import { buildPlanContext } from "@/lib/coach/plan-context";
import { classifyQuestion } from "@/lib/coach/router";
import {
  buildCoachSystemPrompt,
  buildOwnSummary,
  coachMaxTokens,
  coachThreadHistory,
  collectCoachCompletion,
  isOpenAiConfigured,
} from "@/lib/coach/llm";
import { timeZoneForUser } from "@/lib/profile";
import { assertAiCoachConsent } from "@/lib/coach/consent";
import { athleteLocalDayLine } from "@/lib/timezone";
import { authoringCoachId } from "@/lib/coach/author";

export { offlineReply } from "@/lib/coach/offline";
export { isOpenAiConfigured } from "@/lib/coach/llm";

async function replyWithCoach(input: {
  userId: string;
  message: string;
  experienceLevel?: string;
  coachingTone?: string;
  coachingStyle?: string;
  coachName?: string;
  topic?: string;
  art?: string;
  notepad?: boolean;
  history: { role: "user" | "assistant"; content: string }[];
  priorMessages?: Array<{ role: string; content: string }>;
  localDay?: string;
}) {
  const lane = {
    topic: input.topic,
    art: input.art,
    notepad: input.notepad,
  };
  const route = classifyQuestion(input.message, lane);
  const wantsPlan =
    route.primary === "programming" || route.secondary.includes("programming");
  const [planContext, memberProfile] = await Promise.all([
    wantsPlan ? buildPlanContext(input.userId, input.message) : Promise.resolve(""),
    loadMemberContext(input.userId, { topic: input.topic, art: input.art }),
  ]);
  const ownSummary = buildOwnSummary({
    userId: input.userId,
    experienceLevel: input.experienceLevel,
    coachingTone: input.coachingTone,
    topic: input.topic,
    art: input.art,
    notepad: input.notepad,
    localDay: input.localDay,
  });
  const system = buildCoachSystemPrompt({
    topic: input.topic,
    art: input.art,
    route,
    ownSummary,
    planContext,
    coachingStyle: input.coachingStyle,
    coachName: input.coachName,
    message: input.message,
    experienceLevel: input.experienceLevel,
    memberProfile,
    history: input.history,
  });
  const reply = await collectCoachCompletion({
    system,
    history: input.history,
    message: input.message,
    maxTokens: coachMaxTokens(route),
    priorMessages: input.priorMessages ?? input.history,
    notepad: input.notepad,
    userId: input.userId,
    experienceLevel: input.experienceLevel || "beginner",
    coachingTone: input.coachingTone,
    topic: input.topic,
    art: input.art,
  });
  return {
    content: reply.content || EMPTY_COACH_FALLBACK,
    offline: reply.offline,
    reason: reply.reason,
  };
}

export type CoachThreadSummary = {
  id: string;
  updatedAt: string;
  title: string;
};

export type CoachThreadMessage = {
  id: string;
  role: string;
  content: string;
  createdAt: string;
  refused: boolean;
  offline: boolean;
  authorCoachId?: string;
};

function threadTitle(content: string | undefined) {
  const title = (content ?? "").replace(/\s+/g, " ").trim();
  return title ? title.slice(0, 48) : "New chat";
}

export function toCoachThreadMessage(message: {
  id: string;
  role: string;
  content: string;
  createdAt: Date;
  refused: boolean;
  offline: boolean;
  coachId?: string | null;
}): CoachThreadMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
    refused: message.refused,
    offline: message.offline,
    ...(message.coachId ? { authorCoachId: message.coachId } : {}),
  };
}

/** Recent chats for the switcher. Titles are the first thing the member typed. The time is the last message. */
export async function listMemberCoachThreads(userId: string): Promise<CoachThreadSummary[]> {
  const threads = await prisma.chatThread.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: 40,
    include: {
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  });
  const ids = threads.map((thread) => thread.id);
  const firstUsers = ids.length
    ? await prisma.chatMessage.findMany({
        where: { threadId: { in: ids }, role: "user" },
        orderBy: { createdAt: "asc" },
        select: { threadId: true, content: true },
      })
    : [];
  const titleByThread = new Map<string, string>();
  for (const row of firstUsers) {
    if (!titleByThread.has(row.threadId)) titleByThread.set(row.threadId, row.content);
  }
  return threads
    .map((thread) => {
      const last = thread.messages[0]?.createdAt ?? thread.updatedAt;
      return {
        id: thread.id,
        updatedAt: last.toISOString(),
        title: threadTitle(titleByThread.get(thread.id)),
        sort: last.getTime(),
      };
    })
    .sort((a, b) => b.sort - a.sort)
    .slice(0, 20)
    .map(({ sort: _sort, ...row }) => row);
}

/**
 * A fresh thread. An empty latest thread is reused so New chat does not
 * stack blank conversations. Old messages stay on the previous thread.
 */
export async function startMemberCoachThread(userId: string) {
  const latest = await prisma.chatThread.findFirst({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { messages: true } } },
  });
  if (latest && latest._count.messages === 0) return latest;
  return prisma.chatThread.create({
    data: { userId, topic: "", art: "" },
  });
}

export async function deleteMemberCoachThread(userId: string, threadId: string) {
  const thread = await getThreadForUser(threadId, userId);
  await prisma.chatThread.delete({ where: { id: thread.id } });
}

/** The member's one coach thread: the latest conversation, or a new general thread. */
export async function getMemberCoachThread(userId: string) {
  const existing = await prisma.chatThread.findFirst({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (existing) return existing;
  return prisma.chatThread.create({
    data: { userId, topic: "", art: "" },
    include: { messages: true },
  });
}

export async function getOrCreateThread(
  userId: string,
  lane?: { topic?: string; art?: string },
) {
  const topic = lane?.topic ?? "";
  const art = lane?.art ?? "";
  const existing = await prisma.chatThread.findFirst({
    where: { userId, topic, art },
    orderBy: { updatedAt: "desc" },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (existing) {
    return existing;
  }
  return prisma.chatThread.create({
    data: { userId, topic, art },
    include: { messages: true },
  });
}

export async function getThreadForUser(threadId: string, userId: string) {
  const thread = await prisma.chatThread.findUnique({
    where: { id: threadId },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!thread) {
    throw new NotFoundError("Chat not found.");
  }
  if (thread.userId !== userId) {
    throw new ForbiddenError("You cannot open another member's chat.");
  }
  return thread;
}

export async function sendCoachMessage(input: {
  userId: string;
  message: string;
  experienceLevel?: string;
  coachingTone?: string;
  coachingStyle?: string;
  coachName?: string;
  mentionedUserId?: string;
  topic?: string;
  art?: string;
}) {
  const message = input.message.trim().slice(0, 2000);
  if (!message) {
    throw new Error("Type a message first.");
  }
  await assertAiCoachConsent(input.userId);
  const topic = input.topic;
  const art = input.topic === "martial_art" ? input.art : "";
  const thread = await getOrCreateThread(input.userId, { topic, art });
  const history = coachThreadHistory(thread.messages);
  const refusal = detectSafetyRefusal(message, {
    currentUserId: input.userId,
    mentionedUserId: input.mentionedUserId,
  });

  await prisma.chatMessage.create({
    data: { threadId: thread.id, role: "user", content: message },
  });

  if (refusal) {
    logCoachRefusal({ code: refusal.code, userId: input.userId, surface: "chat" });
    const saved = await prisma.chatMessage.create({
      data: {
        threadId: thread.id,
        role: "assistant",
        content: refusal.message,
        coachId: await authoringCoachId(input.userId, input.coachName),
        refused: true,
        refusalCode: refusal.code,
        offline: !isOpenAiConfigured(),
      },
    });
    await prisma.chatThread.update({
      where: { id: thread.id },
      data: { updatedAt: new Date() },
    });
    return { threadId: thread.id, assistant: saved, refused: true };
  }

  const reply = await replyWithCoach({
    userId: input.userId,
    message,
    experienceLevel: input.experienceLevel || "beginner",
    coachingTone: input.coachingTone,
    coachingStyle: input.coachingStyle,
    coachName: input.coachName,
    topic,
    art,
    history,
    priorMessages: thread.messages,
    localDay: athleteLocalDayLine(new Date(), await timeZoneForUser(input.userId)),
  });
  const saved = await prisma.chatMessage.create({
    data: {
      threadId: thread.id,
      role: "assistant",
      content: reply.content,
      coachId: await authoringCoachId(input.userId, input.coachName),
      refused: false,
      offline: reply.offline,
    },
  });
  await prisma.chatThread.update({
    where: { id: thread.id },
    data: { updatedAt: new Date() },
  });
  return { threadId: thread.id, assistant: saved, refused: false };
}

/** One-off SVG Coach answer for a Train notepad. Does not write a chat thread. */
export async function answerScopedCoachQuestion(input: {
  userId: string;
  message: string;
  experienceLevel?: string;
  coachingTone?: string;
  coachingStyle?: string;
  coachName?: string;
  topic?: string;
  art?: string;
}) {
  const message = input.message.trim().slice(0, 2000);
  if (!message) {
    throw new AppError("VALIDATION", "Type a note or question first.");
  }
  const refusal = detectSafetyRefusal(message, { currentUserId: input.userId });
  if (refusal) {
    logCoachRefusal({ code: refusal.code, userId: input.userId, surface: "note" });
    return {
      content: refusal.message,
      offline: !isOpenAiConfigured(),
      refused: true,
      refusalCode: refusal.code,
    };
  }
  const reply = await replyWithCoach({
    userId: input.userId,
    message,
    experienceLevel: input.experienceLevel || "beginner",
    coachingTone: input.coachingTone,
    coachingStyle: input.coachingStyle,
    coachName: input.coachName,
    topic: input.topic,
    art: input.topic === "martial_art" ? input.art : "",
    notepad: true,
    history: [],
    localDay: athleteLocalDayLine(new Date(), await timeZoneForUser(input.userId)),
  });
  return {
    content: reply.content,
    offline: reply.offline,
    refused: false,
  };
}
