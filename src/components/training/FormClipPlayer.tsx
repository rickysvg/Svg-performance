"use client";

import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  FORM_PLAYER_READY_MS,
  FORM_PLAYER_RETRY_MS,
  formClipFallbackLimitMs,
  formEmbedBlocked,
  noteFormEmbedResult,
  releaseFormPlayer,
} from "@/lib/form-player";
import { useSheetBehavior } from "@/components/useSheetBehavior";
import { nocookieEmbedSrc, youtubeThumbSrcs, youtubeVideoId } from "@/lib/form-videos";

type YTPlayer = { destroy?: () => void };

type YoutubeWindow = Window & {
  YT?: {
    Player?: new (
      element: HTMLElement | string,
      options: {
        videoId?: string;
        playerVars?: Record<string, number | string>;
        events?: {
          onReady?: () => void;
          onError?: () => void;
        };
      },
    ) => YTPlayer;
  };
  onYouTubeIframeAPIReady?: () => void;
};

function youtubeWindow() {
  return window as YoutubeWindow;
}

function loadYouTubeApi() {
  const host = youtubeWindow();
  if (host.YT?.Player) return Promise.resolve();
  const retrying = formEmbedBlocked();
  if (retrying) {
    document.querySelector('script[src="https://www.youtube.com/iframe_api"]')?.remove();
  }
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      if (youtubeWindow().YT?.Player) resolve();
      else reject(new Error("YouTube player missing"));
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const previous = host.onYouTubeIframeAPIReady;
      host.onYouTubeIframeAPIReady = () => {
        previous?.();
        done();
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => reject(new Error("YouTube IFrame API failed"));
      document.head.appendChild(script);
      return;
    }
    const timer = window.setInterval(() => {
      if (youtubeWindow().YT?.Player) {
        window.clearInterval(timer);
        resolve();
      }
    }, 100);
    window.setTimeout(() => {
      window.clearInterval(timer);
      if (youtubeWindow().YT?.Player) resolve();
      else reject(new Error("YouTube IFrame API timed out"));
    }, retrying ? FORM_PLAYER_RETRY_MS : FORM_PLAYER_READY_MS);
  });
}

function FormSheet({
  name,
  url,
  onClose,
  fallbackHref,
  sheetExtra,
}: {
  name: string;
  url: string;
  onClose: () => void;
  fallbackHref?: string;
  sheetExtra?: ReactNode;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const panelRef = useSheetBehavior(onClose, true);
  const [phase, setPhase] = useState<"loading" | "ready" | "failed">("loading");
  const src = nocookieEmbedSrc(url);
  const clipMissing = !src || !youtubeVideoId(url);
  const still = youtubeThumbSrcs(url)[0] ?? "";
  const failed = phase === "failed" || clipMissing;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || clipMissing) return;
    const retryLimit = formClipFallbackLimitMs(formEmbedBlocked());
    let cancelled = false;
    let settled = false;
    const slot = document.createElement("div");
    slot.className = "h-full w-full";
    mount.appendChild(slot);
    let player: YTPlayer | null = null;
    const finish = (next: "ready" | "failed") => {
      if (cancelled || settled) return;
      settled = true;
      window.clearTimeout(timeout);
      noteFormEmbedResult(next);
      if (next === "failed") {
        releaseFormPlayer(mount, player);
        player = null;
      }
      setPhase(next);
    };
    const timeout = window.setTimeout(() => finish("failed"), retryLimit);
    const videoId = youtubeVideoId(url);
    const parsed = new URL(src!);
    const start = parsed.searchParams.get("start");
    const end = parsed.searchParams.get("end");
    loadYouTubeApi()
      .then(() => {
        const Player = youtubeWindow().YT?.Player;
        if (cancelled || settled || !Player) return;
        player = new Player(slot, {
          videoId: videoId ?? undefined,
          playerVars: {
            start: start ? Number(start) : 0,
            ...(end ? { end: Number(end) } : {}),
            autoplay: 0,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            enablejsapi: 1,
          },
          events: {
            onReady: () => finish("ready"),
            onError: () => finish("failed"),
          },
        });
      })
      .catch(() => finish("failed"));
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      releaseFormPlayer(mount, player);
      player = null;
    };
  }, [clipMissing, src, url]);

  // Dismiss on click so this sheet is still the hit target for that event.
  // Mouse and touch each fire one click on the element still under the finger.
  // Removing the sheet on pointerdown or pointerup lets that click land on
  // Finish or Cancel underneath. Escape closes from the key handler.
  function dismiss(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  const sheet = (
    <div
      className="fixed inset-0 z-[100] flex cursor-pointer items-end bg-black/70"
      data-form-player
      role="presentation"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        dismiss(event);
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label={`Watch form: ${name}`}
        className="max-h-[85dvh] w-full cursor-auto overflow-y-auto rounded-t-3xl bg-card px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm font-semibold">{name}</p>
          <button
            type="button"
            data-testid="chrome-form-clip-close"
            className="touch-target text-sm font-semibold text-accent"
            onClick={dismiss}
          >
            Close
          </button>
        </div>
        <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
          <div ref={mountRef} data-form-player-mount className="h-full w-full" />
          {phase !== "ready" ? (
            <div className="absolute inset-0 z-10 space-y-3 bg-black" data-form-still>
              {still ? (
                // Still from the clip. Not an outbound YouTube link.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={still} alt="" className="aspect-video w-full object-cover" />
              ) : null}
              {failed ? (
                <p className="px-1 text-sm text-muted">
                  This clip did not load.
                  {fallbackHref ? " Use the link under the player." : " Use the still and the written cues on the exercise."}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        {failed && fallbackHref ? (
          <a
            href={fallbackHref}
            data-clip-fallback
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-accent underline"
          >
            Open the clip
          </a>
        ) : null}
        {sheetExtra}
      </div>
    </div>
  );

  if (typeof document === "undefined") return sheet;
  return createPortal(sheet, document.body);
}

export function FormClipPlayer({
  name,
  url,
  children,
  className,
  fallbackHref,
  sheetExtra,
  buttonAttrs,
}: {
  name: string;
  url: string;
  children: ReactNode;
  className?: string;
  /** Shown when the embed does not load. */
  fallbackHref?: string;
  sheetExtra?: ReactNode;
  buttonAttrs?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="chrome-watch-form"
        className={className ?? "relative shrink-0 text-left"}
        aria-label={`Watch form: ${name}`}
        onClick={() => setOpen(true)}
        {...buttonAttrs}
      >
        {children}
      </button>
      {open ? (
        <FormSheet
          key={`${name}:${url}`}
          name={name}
          url={url}
          fallbackHref={fallbackHref}
          sheetExtra={sheetExtra}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
