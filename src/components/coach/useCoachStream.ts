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

export function useCoachStream() {
  const [streaming, setStreaming] = useState(false);
  const [partial, setPartial] = useState("");
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<FallbackReason | undefined>();
  const [paywall, setPaywall] = useState<PaywallReason | null>(null);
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
    setOffline(false);
    setFallbackReason(undefined);
    let assembled = "";
    let liveOffline = false;
    let liveReason: FallbackReason | undefined;
    let blocked: PaywallReason | null = null;
    let messageId = "";
    let consentRequired = false;

    try {
      const response = await fetch("/api/coach/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (response.status === 403) {
        const payload = (await response.json().catch(() => null)) as { code?: string; error?: string } | null;
        if (payload?.code === "ai_consent") {
          consentRequired = true;
          setError(payload.error || "Agree to the AI coach disclosure before SVG Coach can reply.");
          return {
            content: "",
            offline: false,
            fallbackReason: undefined,
            paywall: null,
            messageId: "",
            consentRequired: true,
          };
        }
      }
      if (response.status === 402) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
          paywall?: PaywallReason;
        } | null;
        const reason = payload?.paywall ?? "locked";
        setPaywall(reason);
        return {
          content: "",
          offline: false,
          fallbackReason: undefined,
          paywall: reason,
          messageId: "",
          consentRequired: false,
        };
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
        if (event.type === "delta") {
          assembled += event.text;
          setPartial(assembled);
        } else if (event.type === "done") {
          assembled = event.content;
          liveOffline = event.offline;
          liveReason = event.fallbackReason;
          setPartial(event.content);
          setOffline(event.offline);
          setFallbackReason(event.fallbackReason);
        } else if (event.type === "error") {
          setError(event.message);
        } else if (event.type === "paywall") {
          assembled = "";
          blocked = event.reason;
          setPartial("");
          setPaywall(event.reason);
        } else if (event.type === "meta") {
          liveOffline = event.offline;
          liveReason = event.fallbackReason;
          if (event.messageId) messageId = event.messageId;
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
    setPaywall,
    start,
    stop,
    setError,
    setPartial,
  };
}
