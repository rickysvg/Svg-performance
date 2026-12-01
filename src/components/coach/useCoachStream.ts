"use client";

import { useRef, useState } from "react";
import {
  STREAM_FAIL_COPY,
  STREAM_STOPPED_MARKER,
  type CoachStreamEvent,
  type CoachStreamRequest,
  type FallbackReason,
} from "@/lib/coach/stream-types";

export type PaywallReason = Extract<CoachStreamEvent, { type: "paywall" }>["reason"];

const PAYWALL_REASONS: readonly PaywallReason[] = [
  "locked",
  "ai_limit",
  "ai_daily_cap",
  "voice",
  "read_aloud",
];

export type CoachStreamView = {
  text: string;
  paywall: PaywallReason | null;
  paywallMessage: string;
  accepted: boolean;
  /** Undefined until a chat event reports the post-send count. Null hides the line. */
  remainingLabel?: string | null;
};

function isPaywallReason(value: string | undefined): value is PaywallReason {
  return PAYWALL_REASONS.includes(value as PaywallReason);
}

/** A 402 is the trial card only when the server says locked. A missing reason is not that card. */
export function denialFromStatus(
  status: number,
  payload: { paywall?: string; code?: string; error?: string } | null,
) {
  if (status === 403 && payload?.code === "ai_consent") {
    return { consent: true, paywall: null as PaywallReason | null, message: payload.error ?? "" };
  }
  if (status === 402 && isPaywallReason(payload?.paywall)) {
    return { consent: false, paywall: payload.paywall, message: payload.error ?? "" };
  }
  return { consent: false, paywall: null as PaywallReason | null, message: payload?.error ?? "" };
}

function reportedRemaining(event: CoachStreamEvent, current: string | null | undefined) {
  if ((event.type === "meta" || event.type === "done") && "remainingLabel" in event) {
    return event.remainingLabel ?? null;
  }
  return current;
}

/** A paywall that arrives after text has started does not wipe that reply. */
export function applyCoachStreamEvent(state: CoachStreamView, event: CoachStreamEvent): CoachStreamView {
  if (event.type === "delta") {
    return { ...state, text: state.text + event.text, accepted: true };
  }
  if (event.type === "meta" || event.type === "done") {
    return {
      ...state,
      text: event.type === "done" ? event.content : state.text,
      accepted: true,
      remainingLabel: reportedRemaining(event, state.remainingLabel),
    };
  }
  if (event.type === "paywall") {
    if (state.text.trim()) return state;
    return {
      text: "",
      paywall: event.reason,
      paywallMessage: event.message,
      accepted: false,
    };
  }
  return state;
}

export function useCoachStream() {
  const [streaming, setStreaming] = useState(false);
  const [partial, setPartial] = useState("");
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<FallbackReason | undefined>();
  const [paywall, setPaywall] = useState<PaywallReason | null>(null);
  const [paywallMessage, setPaywallMessage] = useState("");
  const [accepted, setAccepted] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  function stop() {
    abortRef.current?.abort();
  }

  async function start(body: CoachStreamRequest) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setPartial("");
    setError("");
    setPaywall(null);
    setPaywallMessage("");
    setAccepted(false);
    setOffline(false);
    setFallbackReason(undefined);
    let assembled = "";
    let liveOffline = false;
    let liveReason: FallbackReason | undefined;
    let blocked: PaywallReason | null = null;
    let messageId = "";
    let consentRequired = false;
    let view: CoachStreamView = { text: "", paywall: null, paywallMessage: "", accepted: false };

    try {
      const response = await fetch("/api/coach/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (response.status === 403 || response.status === 402) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
          paywall?: string;
          code?: string;
        } | null;
        const denial = denialFromStatus(response.status, payload);
        if (denial.consent) {
          consentRequired = true;
          setError(denial.message || "Agree to the AI coach disclosure before SVG Coach can reply.");
          return {
            content: "",
            offline: false,
            fallbackReason: undefined,
            paywall: null,
            messageId: "",
            consentRequired: true,
          };
        }
        if (denial.paywall) {
          blocked = denial.paywall;
          setPaywall(denial.paywall);
          setPaywallMessage(denial.message);
          return {
            content: "",
            offline: false,
            fallbackReason: undefined,
            paywall: denial.paywall,
            messageId: "",
            consentRequired: false,
          };
        }
        if (response.status === 402 || response.status === 403) {
          throw new Error(payload?.error || "SVG Coach could not start that reply.");
        }
      }
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error || "SVG Coach could not start that reply.");
      }
      if (!response.body) {
        throw new Error("SVG Coach could not start that reply.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const take = (frame: string) => {
        const line = frame.trim();
        if (!line.startsWith("data:")) return;
        const event = JSON.parse(line.slice(5).trim()) as CoachStreamEvent;
        const next = applyCoachStreamEvent(view, event);
        const keptReply = event.type === "paywall" && view.text.trim().length > 0;
        view = next;
        assembled = next.text;
        if (event.type === "delta" || event.type === "done") {
          setPartial(next.text);
          setAccepted(true);
        } else if (event.type === "error") {
          setError(event.message);
        } else if (event.type === "paywall" && !keptReply) {
          blocked = next.paywall;
          setPaywall(next.paywall);
          setPaywallMessage(next.paywallMessage);
        } else if (event.type === "meta") {
          liveOffline = event.offline;
          liveReason = event.fallbackReason;
          if (event.messageId) messageId = event.messageId;
          setAccepted(true);
          setOffline(event.offline);
          setFallbackReason(event.fallbackReason);
        }
        if (event.type === "done") {
          liveOffline = event.offline;
          liveReason = event.fallbackReason;
          setOffline(event.offline);
          setFallbackReason(event.fallbackReason);
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) take(part);
      }
      if (buffer.trim()) take(buffer);
      return {
        content: blocked ? "" : assembled,
        offline: liveOffline,
        fallbackReason: liveReason,
        paywall: blocked,
        messageId,
        consentRequired,
        remainingLabel: view.remainingLabel,
      };
    } catch (caught) {
      if (controller.signal.aborted) {
        const kept = assembled.includes("[Stopped")
          ? assembled
          : assembled
            ? `${assembled}${STREAM_STOPPED_MARKER}`
            : assembled;
        setPartial(kept);
        return {
          content: kept,
          offline: liveOffline,
          fallbackReason: liveReason,
          paywall: blocked,
          messageId,
          consentRequired,
          remainingLabel: view.remainingLabel,
        };
      }
      const message =
        caught instanceof Error ? caught.message : STREAM_FAIL_COPY;
      setError(message);
      return {
        content: "",
        offline: liveOffline,
        fallbackReason: liveReason,
        paywall: blocked,
        messageId,
        consentRequired,
      };
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  return {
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
    setError,
    setPartial,
  };
}
