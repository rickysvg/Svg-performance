import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  deleteMemberCoachThread,
  getThreadForUser,
  listMemberCoachThreads,
  startMemberCoachThread,
} from "@/lib/coach/chat";
import { athleteReplySuffix } from "@/lib/coach/chat-facts";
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

  it("reuses an empty thread instead of stacking blanks", async () => {
    const user = await makeUser("blank-chat@example.com");
    const first = await startMemberCoachThread(user.id);
    const second = await startMemberCoachThread(user.id);
    expect(second.id).toBe(first.id);
  });
});
