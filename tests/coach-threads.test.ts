import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  deleteMemberCoachThread,
  getThreadForUser,
  listMemberCoachThreads,
  startMemberCoachThread,
} from "@/lib/coach/chat";
import { athleteReplySuffix } from "@/lib/coach/chat-facts";
import { formatChatListWhen, stampChatActivity } from "@/lib/coach/chat-list";
import { makeUser, resetDatabase } from "./helpers";

describe("coach threads", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("starts a fresh thread and leaves the old messages behind", async () => {
    const user = await makeUser("chats@example.com");
    const first = await prisma.chatThread.create({
      data: {
        userId: user.id,
        messages: {
          create: {
            role: "user",
            content: "Fight in 6 weeks. Sparring 3x/week. Walking around at 172.",
          },
        },
      },
      include: { messages: true },
    });
    const next = await startMemberCoachThread(user.id);
    expect(next.id).not.toBe(first.id);
    const opened = await getThreadForUser(next.id, user.id);
    expect(opened.messages).toHaveLength(0);
    const old = await getThreadForUser(first.id, user.id);
    expect(old.messages).toHaveLength(1);
    const suffix = athleteReplySuffix({
      prior: opened.messages,
      message: "What should I train this week?",
    });
    expect(suffix).not.toMatch(/6 weeks out/);
    expect(suffix).not.toMatch(/3x\/week/);
    const listed = await listMemberCoachThreads(user.id);
    expect(listed.map((row) => row.id)).toContain(first.id);
    expect(listed.map((row) => row.id)).toContain(next.id);
    expect(listed.find((row) => row.id === first.id)?.title).toMatch(/Fight in 6 weeks/);
    await deleteMemberCoachThread(user.id, first.id);
    expect(await prisma.chatThread.findUnique({ where: { id: first.id } })).toBeNull();
    expect(await prisma.chatMessage.count({ where: { threadId: first.id } })).toBe(0);
  });

  it("lists duplicate titles newest first with a date on each row", async () => {
    const user = await makeUser("dated-chats@example.com");
    const older = await prisma.chatThread.create({
      data: {
        userId: user.id,
        updatedAt: new Date("2026-11-30T15:30:00.000Z"),
        messages: {
          create: {
            role: "user",
            content: "What should I train this week?",
            createdAt: new Date("2026-11-28T18:00:00.000Z"),
          },
        },
      },
    });
    const newer = await prisma.chatThread.create({
      data: {
        userId: user.id,
        updatedAt: new Date("2026-11-28T12:00:00.000Z"),
        messages: {
          create: [
            {
              role: "user",
              content: "What should I train this week?",
              createdAt: new Date("2026-11-28T12:00:00.000Z"),
            },
            {
              role: "assistant",
              content: "Lift Monday.",
              createdAt: new Date("2026-11-30T15:30:00.000Z"),
            },
          ],
        },
      },
    });
    const listed = await listMemberCoachThreads(user.id);
    expect(listed.map((row) => row.id).slice(0, 2)).toEqual([newer.id, older.id]);
    expect(listed[0]?.title).toBe(listed[1]?.title);
    expect(formatChatListWhen(listed[0]!.updatedAt, "America/Denver")).toMatch(/Nov 30/);
    expect(formatChatListWhen(listed[1]!.updatedAt, "America/Denver")).toMatch(/Nov 28/);
    expect(formatChatListWhen(listed[0]!.updatedAt, "America/Denver")).not.toBe(
      formatChatListWhen(listed[1]!.updatedAt, "America/Denver"),
    );
    const bumped = stampChatActivity(listed, older.id, "2026-12-01T16:00:00.000Z");
    expect(bumped[0]?.id).toBe(older.id);
    expect(bumped[0]?.updatedAt).toBe("2026-12-01T16:00:00.000Z");
  });

  it("reuses an empty thread instead of stacking blanks", async () => {
    const user = await makeUser("blank-chat@example.com");
    const first = await startMemberCoachThread(user.id);
    const second = await startMemberCoachThread(user.id);
    expect(second.id).toBe(first.id);
  });
});
