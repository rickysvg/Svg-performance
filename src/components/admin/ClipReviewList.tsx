"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { decideClipReviewAction } from "@/app/actions/clip-review";
import { DeskBadge } from "@/components/admin/DeskStatus";
import { FormClipPlayer } from "@/components/training/FormClipPlayer";
import { deskSurfaceClass } from "@/lib/admin-desk-status";

export type ClipReviewRow = {
  id: string;
  name: string;
  watchUrl: string;
  videoStart: number;
  channel: string;
};

function clock(totalSeconds: number) {
  const safe = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function ReviewActions({ exerciseId }: { exerciseId: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(decideClipReviewAction, {});

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [router, state.ok]);

  return (
    <form action={action} className="mt-4 space-y-2">
      <input type="hidden" name="exerciseId" value={exerciseId} />
      <button
        type="submit"
        name="decision"
        value="cleared"
        disabled={pending}
        data-clip-clear
        className="touch-target w-full rounded-full bg-accent text-sm font-semibold text-black disabled:opacity-60"
      >
        Clear
      </button>
      <button
        type="submit"
        name="decision"
        value="held"
        disabled={pending}
        data-clip-hold
        className="touch-target w-full rounded-full border border-line text-sm font-semibold disabled:opacity-60"
      >
        Hold
      </button>
      {state.error ? (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

export function ClipReviewList({ rows }: { rows: ClipReviewRow[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted">No clips waiting on a confidence check.</p>;
  }
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.id}>
          <FormClipPlayer
            name={row.name}
            url={row.watchUrl}
            fallbackHref={row.watchUrl}
            className={`hc-panel flex w-full min-h-11 items-center justify-between gap-3 px-4 py-3 text-left ${deskSurfaceClass("attention")}`}
            buttonAttrs={{ "data-clip-review": row.name, "data-desk-tone": "attention" }}
            sheetExtra={
              <>
                {row.videoStart > 0 ? (
                  <p className="mt-3 text-sm text-muted" data-clip-start={row.videoStart}>
                    Starts at {clock(row.videoStart)}. {row.channel}
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-muted">{row.channel}</p>
                )}
                <ReviewActions exerciseId={row.id} />
              </>
            }
          >
            <span>{row.name}</span>
            <DeskBadge tone="attention" label="Needs review" />
          </FormClipPlayer>
        </li>
      ))}
    </ul>
  );
}
