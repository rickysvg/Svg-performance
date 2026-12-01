"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { StatusBanner } from "@/components/StatusBanner";
import { AiPaywallPrompt } from "@/components/upgrade/AiPaywallPrompt";
import { useCoachStream } from "@/components/coach/useCoachStream";
import type { UserRole } from "@/lib/auth";
import type { FallbackReason } from "@/lib/coach/stream-types";
import { COACH_PUBLIC_NAME } from "@/lib/coach/topics";
import { coachReplyLabel, isAiCoachId, resolveAiCoach } from "@/lib/coaches";
import { COACH_SUGGESTIONS, COACH_WELCOME } from "@/lib/coach/welcome";
import type { CoachThreadMessage, CoachThreadSummary } from "@/lib/coach/chat";
import { formatChatListWhen, stampChatActivity } from "@/lib/coach/chat-list";
import { CoachSpeakButton } from "@/components/coach/CoachSpeakButton";
import { CoachMarkdown } from "@/components/coach/CoachMarkdown";
import { AiCoachConsent } from "@/components/coach/AiCoachConsent";
import { ReportCoachReply } from "@/components/coach/ReportCoachReply";

type ChatBubble = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  refused?: boolean;
  offline?: boolean;
  fallbackReason?: FallbackReason;
  live?: boolean;
  authorCoachId?: string;
};

function civilDay(value: string | undefined, timeZone: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || undefined,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function dayHeading(value: string | undefined, timeZone: string) {
  const key = civilDay(value, timeZone);
  if (!key) return "";
  const today = civilDay(new Date().toISOString(), timeZone);
  const yesterday = civilDay(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(), timeZone);
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: timeZone || undefined,
  }).format(new Date(value!));
}

function formatStamp(value: string | undefined, timeZone: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timeZone || undefined,
  }).format(date);
}

export function CoachBubble({
  speaker,
  content,
  createdAt,
  timeZone = "",
  refused,
  offline,
  coachName = COACH_PUBLIC_NAME,
  coachId,
  audioRef,
  messageId,
}: {
  speaker: "user" | "assistant";
  content: string;
  createdAt?: string;
  timeZone?: string;
  refused?: boolean;
  offline?: boolean;
  fallbackReason?: FallbackReason;
  viewerRole?: UserRole;
  coachName?: string;
  coachThumb?: string;
  coachId?: string;
  audioRef?: RefObject<HTMLAudioElement | null>;
  messageId?: string;
}) {
  const mine = speaker === "user";
  const quick = speaker === "assistant" && Boolean(offline);
  const authored =
    speaker === "assistant" && coachId && isAiCoachId(coachId) ? resolveAiCoach(coachId) : null;
  const label = speaker === "user" ? "You" : coachReplyLabel(coachId);
  const thumb = authored?.thumb;
  const stamp = formatStamp(createdAt, timeZone);
  return (
    <article
      className={`flex ${mine ? "justify-end" : "justify-start"}`}
      data-coach-speak={mine ? undefined : "reply"}
      data-coach-name={mine ? undefined : label}
    >
      <div className={`flex max-w-[82%] items-end gap-2 ${mine ? "flex-row-reverse" : ""}`}>
        {speaker === "assistant" && thumb ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumb}
              alt=""
              width={96}
              height={96}
              className="mb-4 h-7 w-7 shrink-0 rounded-full object-cover ring-2 ring-accent"
            />
          </>
        ) : null}
        <div className={mine ? "text-right" : ""}>
          <p className="sr-only" data-coach-speaker={label}>
            {label}
            {refused ? " · safety refusal" : ""}
            {quick ? " · quick answer" : ""}
          </p>
          <div
            className={`rounded-2xl px-3 py-2 text-sm [&_[data-coach-markdown]]:mt-0 ${
              mine
                ? "rounded-br-md bg-[#CBF805] text-black"
                : "rounded-bl-md bg-[#101216] text-white ring-1 ring-white/10"
            }`}
          >
            {speaker === "assistant" ? (
              <CoachMarkdown text={content} />
            ) : (
              <p className="whitespace-pre-wrap">{content}</p>
            )}
          </div>
          <div className={`mt-1 flex items-center gap-2 ${mine ? "justify-end" : ""}`}>
            {stamp ? (
              <p className="text-[10px] text-white/45" data-coach-time>
                {stamp}
              </p>
            ) : null}
            {speaker === "assistant" && coachId && audioRef ? (
              <CoachSpeakButton text={content} coachId={coachId} audioRef={audioRef} />
            ) : null}
            {speaker === "assistant" && messageId ? <ReportCoachReply messageId={messageId} /> : null}
          </div>
        </div>
      </div>
    </article>
  );
}

function toBubbles(rows: CoachThreadMessage[]): ChatBubble[] {
  return rows.map((message) => ({
    id: message.id,
    role: message.role === "user" ? "user" : "assistant",
    content: message.content,
    createdAt: message.createdAt,
    refused: message.refused,
    offline: message.offline,
    authorCoachId: message.authorCoachId,
  }));
}

export function CoachLiveThread({
  threadId,
  chats = [],
  viewerRole = "member",
  coachName = COACH_PUBLIC_NAME,
  coachId = "skye",
  coachingStyle,
  coachThumb,
  timeZone = "",
  initialMessages,
  remainingLabel = null,
  needsConsent = false,
}: {
  threadId: string;
  chats?: CoachThreadSummary[];
  viewerRole?: UserRole;
  coachName?: string;
  coachId?: string;
  coachingStyle?: string;
  coachThumb?: string;
  timeZone?: string;
  initialMessages: CoachThreadMessage[];
  remainingLabel?: string | null;
  needsConsent?: boolean;
}) {
  const [activeThreadId, setActiveThreadId] = useState(threadId);
  const [chatList, setChatList] = useState(chats);
  const [chatError, setChatError] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [freshChat, setFreshChat] = useState(false);
  const [messages, setMessages] = useState<ChatBubble[]>(toBubbles(initialMessages));
  const [draft, setDraft] = useState("");
  const [consentOpen, setConsentOpen] = useState(needsConsent);
  const [liveRemaining, setLiveRemaining] = useState(remainingLabel);
  useEffect(() => {
    setLiveRemaining(remainingLabel);
  }, [remainingLabel]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const {
    streaming,
    partial,
    error,
    offline,
    fallbackReason,
    paywall,
    paywallMessage,
    accepted,
    setPaywall,
    start,
    stop,
    setPartial,
  } = useCoachStream();
  const chatEpoch = useRef(0);
  const empty = messages.length === 0 && (!streaming || freshChat);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, partial, streaming]);

  async function sendText(raw: string) {
    const message = raw.trim();
    if (!message || streaming) return;
    if (needsConsent) {
      setConsentOpen(true);
      return;
    }
    setFreshChat(false);
    setDraft("");
    // Optimistic ids are minted when the member sends, not while the thread renders.
    // eslint-disable-next-line react-hooks/purity
    const userId = `local-user-${Date.now()}`;
    setMessages((current) => [
      ...current,
      { id: userId, role: "user", content: message, createdAt: new Date().toISOString() },
    ]);
    const sentAt = new Date().toISOString();
    setChatList((current) =>
      stampChatActivity(
        current.map((chat) =>
          chat.id === activeThreadId && chat.title === "New chat"
            ? { ...chat, title: message.slice(0, 48) }
            : chat,
        ),
        activeThreadId,
        sentAt,
      ),
    );
    const epoch = chatEpoch.current;
    const result = await start({
      kind: "chat",
      message,
      threadId: activeThreadId,
      coachId,
      coachingStyle,
    });
    if (epoch !== chatEpoch.current) return;
    if (result.consentRequired) {
      setConsentOpen(true);
      return;
    }
    if (result.paywall) return;
    const reply = result.content;
    if (result.remainingLabel !== undefined) setLiveRemaining(result.remainingLabel);
    if (reply) {
      const repliedAt = new Date().toISOString();
      setChatList((current) => stampChatActivity(current, activeThreadId, repliedAt));
      setMessages((current) => [
        ...current,
        {
          id: result.messageId || `local-assistant-${Date.now()}`,
          role: "assistant",
          content: reply,
          createdAt: repliedAt,
          authorCoachId: coachId,
          offline: result.offline || offline,
          fallbackReason: result.fallbackReason || fallbackReason,
        },
      ]);
    }
  }

  async function onSend(event: React.FormEvent) {
    event.preventDefault();
    await sendText(draft);
  }

  async function onNewChat() {
    chatEpoch.current += 1;
    stop();
    setPartial("");
    setFreshChat(true);
    setMessages([]);
    setDraft("");
    setChatError("");
    setPendingDeleteId(null);
    const response = await fetch("/api/coach/threads", { method: "POST" });
    if (!response.ok) {
      setChatError("Could not start a new chat.");
      return;
    }
    const body = (await response.json()) as { thread?: CoachThreadSummary };
    if (!body.thread?.id) {
      setChatError("Could not start a new chat.");
      return;
    }
    setActiveThreadId(body.thread.id);
    setChatList((current) => [
      body.thread!,
      ...current.filter((chat) => chat.id !== body.thread!.id),
    ]);
  }

  async function openChat(id: string) {
    if (id === activeThreadId) return;
    chatEpoch.current += 1;
    if (streaming) stop();
    setPartial("");
    setChatError("");
    const response = await fetch(`/api/coach/threads/${id}`);
    if (!response.ok) {
      setChatError("Could not open that chat.");
      return;
    }
    const body = (await response.json()) as { messages?: CoachThreadMessage[] };
    setFreshChat(false);
    setActiveThreadId(id);
    setMessages(toBubbles(body.messages ?? []));
    setDraft("");
  }

  async function removeChat(id: string) {
    if (streaming) return;
    setPendingDeleteId(id);
  }

  async function confirmDelete() {
    const id = pendingDeleteId;
    if (!id || streaming) return;
    setPendingDeleteId(null);
    setChatError("");
    const response = await fetch(`/api/coach/threads/${id}`, { method: "DELETE" });
    if (!response.ok) {
      setChatError("Could not delete that chat.");
      return;
    }
    const remaining = chatList.filter((chat) => chat.id !== id);
    setChatList(remaining);
    if (id !== activeThreadId) return;
    const next = remaining[0];
    if (next) {
      await openChat(next.id);
      return;
    }
    await onNewChat();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        data-coach-chats
        className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-1.5"
      >
        {pendingDeleteId ? (
          <div
            data-coach-delete-confirm
            role="dialog"
            aria-label="Delete this chat?"
            className="flex items-center gap-2 text-[11px]"
          >
            <p>Delete this chat?</p>
            <button
              type="button"
              data-coach-delete-cancel
              onClick={() => setPendingDeleteId(null)}
              className="text-white/70"
            >
              Cancel
            </button>
            <button
              type="button"
              data-coach-delete-confirm-yes
              onClick={() => void confirmDelete()}
              className="font-medium text-[#CBF805]"
            >
              Delete
            </button>
          </div>
        ) : null}
        <button
          type="button"
          data-coach-new-chat
          onClick={() => void onNewChat()}
          className="shrink-0 rounded-full border border-[#cbf805]/50 px-2.5 py-1 text-[11px] font-medium text-[#CBF805]"
        >
          New chat
        </button>
        {chatList.length > 0 ? (
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer truncate text-[11px] text-white/70">Past chats</summary>
            <ul className="mt-1 max-h-36 space-y-1 overflow-y-auto">
              {chatList.map((chat) => (
                <li key={chat.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    data-coach-open-chat={chat.id}
                    onClick={() => void openChat(chat.id)}
                    className={`min-w-0 flex-1 truncate text-left text-[11px] ${
                      chat.id === activeThreadId ? "text-[#CBF805]" : "text-white/80"
                    }`}
                  >
                    <span className="block truncate">{chat.title}</span>
                    <span className="block text-[10px] text-white/45" data-coach-chat-when={chat.updatedAt}>
                      {formatChatListWhen(chat.updatedAt, timeZone)}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-coach-delete-chat={chat.id}
                    onClick={() => void removeChat(chat.id)}
                    className="shrink-0 text-[11px] text-white/45"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" data-coach-thread>
        <audio ref={audioRef} data-coach-audio playsInline preload="auto" className="hidden" />
        {empty ? (
          <CoachBubble
            speaker="assistant"
            content={COACH_WELCOME}
            coachName={coachName}
            coachThumb={coachThumb}
            viewerRole={viewerRole}
          />
        ) : (
          messages.map((message, index) => {
            const day = civilDay(message.createdAt, timeZone);
            const previous = civilDay(messages[index - 1]?.createdAt, timeZone);
            const heading = day && day !== previous ? dayHeading(message.createdAt, timeZone) : "";
            return (
              <div key={message.id}>
                {heading ? (
                  <p data-chat-day={day} className="py-2 text-center text-[11px] uppercase tracking-wide text-white/45">
                    {heading}
                  </p>
                ) : null}
                <CoachBubble
                  speaker={message.role}
                  content={message.content}
                  createdAt={message.createdAt}
                  timeZone={timeZone}
                  refused={message.refused}
                  offline={message.offline}
                  fallbackReason={message.fallbackReason}
                  viewerRole={viewerRole}
                  coachName={coachName}
                  coachId={message.authorCoachId || undefined}
                  audioRef={audioRef}
                  messageId={message.role === "assistant" ? message.id : undefined}
                />
              </div>
            );
          })
        )}

        {accepted && streaming && !freshChat ? (
          <article data-coach-stream className="flex justify-start">
            <div className="max-w-[82%] rounded-2xl rounded-bl-md bg-[#101216] px-3 py-2 text-sm text-white ring-1 ring-white/10">
              <p className="sr-only" data-coach-speaker={coachName}>
                {coachName}
                {offline ? " · quick answer" : ""}
                {streaming && !partial ? " · typing" : ""}
              </p>
              {streaming && !partial ? (
                <p data-coach-typing className="flex items-center gap-1 py-1" aria-label="Typing">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#CBF805]" />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#CBF805] [animation-delay:120ms]" />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#CBF805] [animation-delay:240ms]" />
                </p>
              ) : (
                <CoachMarkdown text={partial} />
              )}
            </div>
          </article>
        ) : null}
        <div ref={bottomRef} />
      </div>

      <form
        data-testid="coach-form"
        onSubmit={onSend}
        className="shrink-0 border-t border-[#cbf805]/30 bg-[#0b0c0e] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {empty ? (
          <div className="mb-2 flex gap-2 overflow-x-auto pb-1" data-coach-suggestions>
            {COACH_SUGGESTIONS.map((suggestion) => (
              <button
                data-testid={`coach-suggestion-${suggestion}`}
                key={suggestion}
                type="button"
                className="shrink-0 rounded-full border border-[#cbf805]/45 px-3 py-1.5 text-xs text-white"
                onClick={() => void sendText(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        ) : null}
        {liveRemaining ? (
          <p data-ai-remaining className="mb-1 text-[10px] text-white/45">
            {liveRemaining}
          </p>
        ) : null}
        <AiCoachConsent open={consentOpen} onClose={() => setConsentOpen(false)} />
        <StatusBanner error={error || chatError} />
        {paywall ? (
          <AiPaywallPrompt reason={paywall} message={paywallMessage} onDismiss={() => setPaywall(null)} />
        ) : null}
        <div className="flex items-end gap-2">
          <label className="sr-only" htmlFor="coach-message">
            Message
          </label>
          <textarea
            data-testid="coach-message"
            id="coach-message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={1}
            disabled={streaming}
            enterKeyHint="send"
            className="max-h-24 min-h-11 flex-1 resize-none rounded-2xl border border-white/10 bg-[#101216] px-3 py-2.5 text-base text-white placeholder:text-white/40"
            placeholder="Message"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void sendText(draft);
              }
            }}
          />
          <button
            type="submit"
            disabled={streaming || !draft.trim()}
            data-coach-send
            className="touch-target h-11 shrink-0 rounded-full bg-[#CBF805] px-4 text-sm font-semibold text-black disabled:opacity-60"
          >
            Send
          </button>
          {streaming ? (
            <button
              type="button"
              data-coach-stop
              onClick={stop}
              className="touch-target h-11 shrink-0 rounded-full border border-white/20 px-3 text-sm font-semibold text-white"
            >
              Stop
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
