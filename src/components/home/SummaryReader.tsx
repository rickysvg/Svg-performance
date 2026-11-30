"use client";

import { useEffect, useRef, useState } from "react";
import { AiPaywallPrompt } from "@/components/upgrade/AiPaywallPrompt";
import type { PaywallReason } from "@/components/coach/useCoachStream";
import {
  pauseCoachPlayback,
  playCoachBytes,
  stopCoachPlayback,
  reportCoachAudioIssue,
  resumeCoachPlayback,
  speakFallback,
  unlockCoachAudio,
  COACH_AUDIO_FAILED,
} from "@/lib/coach/spoken-audio";
import { firstSpokenChunk, summaryReadAction } from "@/lib/coach/browser-speech";
import { coachVoiceEnabled } from "@/lib/coach/config";

type Phase = "idle" | "loading" | "playing" | "paused";

const SPEECH_MISSING =
  "This browser can't read the summary aloud. The plan above is still yours to use.";

export function SummaryReader(props: {
  script: string;
  coachId: string;
  readAloudsLeft?: number;
}) {
  if (!coachVoiceEnabled()) return null;
  return <SummaryReaderLive {...props} />;
}

function SummaryReaderLive({
  script,
  coachId,
  readAloudsLeft = 1,
}: {
  script: string;
  coachId: string;
  readAloudsLeft?: number;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState("");
  const [paywall, setPaywall] = useState<PaywallReason | null>(null);
  const [paywallMessage, setPaywallMessage] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const modeRef = useRef<"audio" | "speech" | null>(null);
  const tokenRef = useRef(0);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      stopCoachPlayback();
      window.speechSynthesis?.cancel();
    };
  }, []);

  function pauseAll() {
    if (modeRef.current === "speech") window.speechSynthesis?.pause();
    else pauseCoachPlayback();
    setPhase("paused");
  }

  function resumeAll() {
    if (modeRef.current === "speech") {
      window.speechSynthesis?.resume();
      setPhase("playing");
      return;
    }
    void resumeCoachPlayback()
      .then(() => setPhase("playing"))
      .catch(() => {
        reportCoachAudioIssue(COACH_AUDIO_FAILED);
        setNotice(SPEECH_MISSING);
        setPhase("idle");
      });
  }

  function fallbackSpeech(token: number) {
    window.speechSynthesis?.cancel();
    const started = speakFallback(script, coachId);
    if (!started) {
      setNotice(SPEECH_MISSING);
      setPhase("idle");
      return;
    }
    modeRef.current = "speech";
    setPhase("playing");
    const chunks = script.split(/(?<=[.!?])\s+/).filter(Boolean);
    const guess = Math.max(4000, chunks.length * 3500);
    window.setTimeout(() => {
      if (tokenRef.current === token && modeRef.current === "speech") setPhase("idle");
    }, guess);
  }

  async function fetchAudio(token: number) {
    try {
      const response = await fetch("/api/coach/today-summary", {
        cache: "no-store",
        headers: { Accept: "audio/mpeg, application/json" },
      });
      if (tokenRef.current !== token) return;
      if (response.status === 402) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
          paywall?: PaywallReason;
        } | null;
        window.speechSynthesis?.cancel();
        stopCoachPlayback();
        modeRef.current = null;
        setPaywallMessage(payload?.error ?? "");
        setPaywall(payload?.paywall ?? "read_aloud");
        setPhase("idle");
        return;
      }
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || !type.includes("audio")) {
        throw new Error("tts");
      }
      const bytes = await response.arrayBuffer();
      if (tokenRef.current !== token || bytes.byteLength < 32) throw new Error("tts");
      window.speechSynthesis?.cancel();
      modeRef.current = "audio";
      await playCoachBytes(bytes, {
        onEnded: () => {
          if (tokenRef.current === token) setPhase("idle");
        },
      });
      if (tokenRef.current === token) setPhase("playing");
    } catch {
      if (tokenRef.current !== token) return;
      reportCoachAudioIssue(COACH_AUDIO_FAILED);
      fallbackSpeech(token);
    }
  }

  function stopAll() {
    tokenRef.current += 1;
    stopCoachPlayback();
    window.speechSynthesis?.cancel();
    modeRef.current = null;
    setPhase("idle");
  }

  function onRead() {
    const next = summaryReadAction({ phase, readAloudsLeft });
    if (next === "wait") return;
    if (next === "pause") {
      pauseAll();
      return;
    }
    if (next === "resume") {
      resumeAll();
      return;
    }
    if (next === "blocked") {
      setPaywall(readAloudsLeft <= 0 && phase === "idle" ? "read_aloud" : "read_aloud");
      setPhase("idle");
      return;
    }
    setNotice("");
    unlockCoachAudio(audioRef.current);
    const token = tokenRef.current + 1;
    tokenRef.current = token;
    modeRef.current = null;
    const lead = firstSpokenChunk(script);
    const started = speakFallback(lead, coachId);
    if (started) {
      modeRef.current = "speech";
      setPhase("playing");
    } else {
      setPhase("loading");
    }
    void fetchAudio(token);
  }

  const label =
    phase === "loading"
      ? "Loading…"
      : phase === "playing"
        ? "Pause"
        : phase === "paused"
          ? "Resume"
          : "Read it to me";
  const live = phase === "loading" || phase === "playing" || phase === "paused";

  return (
    <div className="space-y-2">
      <audio ref={audioRef} data-summary-audio playsInline preload="auto" className="hidden" />
      <div className="flex gap-2">
        <button
          data-testid="home-summary-read"
          type="button"
          data-summary-read
          data-summary-state={phase}
          aria-pressed={phase === "playing"}
          aria-busy={phase === "loading"}
          onClick={onRead}
          className="touch-target flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-accent px-4 text-base font-semibold text-black"
        >
          <span aria-hidden className="text-lg">
            {phase === "loading" ? "…" : phase === "playing" ? "❚❚" : "▶"}
          </span>
          {label}
        </button>
        {live ? (
          <button
            type="button"
            data-summary-stop
            onClick={stopAll}
            className="touch-target shrink-0 rounded-full border border-line px-4 text-sm font-semibold"
          >
            Stop
          </button>
        ) : null}
      </div>
      {paywall ? (
        <AiPaywallPrompt reason={paywall} message={paywallMessage} onDismiss={() => setPaywall(null)} />
      ) : null}
      {notice ? (
        <p role="alert" data-summary-speech-note className="text-sm text-muted">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
