import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { canUseCoachChat } from "@/lib/coach-access";
import { listMemberCoachThreads, startMemberCoachThread } from "@/lib/coach/chat";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to talk to SVG Coach." }, { status: 401 });
  }
  if (!(await canUseCoachChat(user))) {
    return NextResponse.json({ error: "Coach chat is locked." }, { status: 403 });
  }
  const threads = await listMemberCoachThreads(user.id);
  return NextResponse.json({ threads });
}

export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to talk to SVG Coach." }, { status: 401 });
  }
  if (!(await canUseCoachChat(user))) {
    return NextResponse.json({ error: "Coach chat is locked." }, { status: 403 });
  }
  const thread = await startMemberCoachThread(user.id);
  return NextResponse.json({
    thread: {
      id: thread.id,
      updatedAt: thread.updatedAt.toISOString(),
      title: "New chat",
    },
  });
}
