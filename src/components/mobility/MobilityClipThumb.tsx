"use client";

import { useMemo, useState } from "react";
import { MobilityFigure } from "@/components/mobility/MobilityFigure";
import { FormClipPlayer } from "@/components/training/FormClipPlayer";
import { youtubeThumbSrcs } from "@/lib/form-videos";

/**
 * Same play mark as the workout logger thumbnail, scaled for the 96px
 * illustration box (the logger mark is 24px on a 56px thumb).
 */
function PlayMark() {
  return (
    <span
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
      data-testid="mobility-video-play"
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/65">
        <svg viewBox="0 0 12 12" className="ml-0.5 h-5 w-5 text-accent" aria-hidden>
          <path d="M3 2.2v7.6L10 6z" fill="currentColor" />
        </svg>
      </span>
    </span>
  );
}

/**
 * Left side of a mobility routine card. A configured YouTube form clip
 * shows that video's still, with a play button that opens the form sheet.
 * No clip, or a still that never loads, keeps the stick-figure demo.
 */
export function MobilityClipThumb({
  blockKey,
  title,
  videoUrl,
}: {
  blockKey: string;
  title: string;
  videoUrl?: string;
}) {
  const stills = useMemo(() => (videoUrl ? youtubeThumbSrcs(videoUrl) : []), [videoUrl]);
  const sourceKey = `${blockKey}:${videoUrl ?? ""}`;
  const [index, setIndex] = useState(0);
  const [seenKey, setSeenKey] = useState(sourceKey);
  if (sourceKey !== seenKey) {
    setSeenKey(sourceKey);
    setIndex(0);
  }

  if (!videoUrl || index >= stills.length) {
    return <MobilityFigure blockKey={blockKey} title={title} />;
  }

  const src = stills[index] ?? "";
  return (
    <FormClipPlayer
      name={title}
      url={videoUrl}
      className="relative block shrink-0 border-0 bg-transparent p-0 text-left"
      buttonAttrs={{ "data-mobility-video-thumb": blockKey }}
    >
      <span className="relative block h-24 w-24 overflow-hidden rounded-xl bg-black">
        {/* YouTube still of the clip. Not SVG coaching film. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt=""
          width={96}
          height={96}
          data-testid="mobility-video-thumb-img"
          onError={() => setIndex((current) => current + 1)}
          className="h-full w-full object-cover"
        />
        <PlayMark />
      </span>
    </FormClipPlayer>
  );
}
