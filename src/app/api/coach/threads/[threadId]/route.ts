import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { canUseCoachChat } from "@/lib/coach-access";
import { deleteMemberCoachThread, getThreadForUser, toCoachThreadMessage } from "@/lib/coach/chat";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to talk to SVG Coach." }, { status: 401 });
  }
  if (!(await canUseCoachChat(user))) {
    return NextResponse.json({ error: "Coach chat is locked." }, { status: 403 });
  }
  const { threadId } = await params;
  try {
    const thread = await getThreadForUser(threadId, user.id);
    return NextResponse.json({
      thread: { id: thread.id },
      messages: thread.messages.map(toCoachThreadMessage),
    });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    throw error;
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to talk to SVG Coach." }, { status: 401 });
  }
  if (!(await canUseCoachChat(user))) {
    return NextResponse.json({ error: "Coach chat is locked." }, { status: 403 });
  }
  const { threadId } = await params;
  try {
    await deleteMemberCoachThread(user.id, threadId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    throw error;
  }
}
