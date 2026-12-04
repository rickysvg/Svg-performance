import { SESSION_DURATION_CAP_SECONDS } from "@/lib/share-card";

export { SESSION_DURATION_CAP_SECONDS };

/**
 * A draft left open longer than this is not a live clock. The header shows
 * Paused instead of a multi-day count such as 1397:25.
 */
export const STALE_DRAFT_SECONDS = 12 * 60 * 60;

/**
 * A quiet stretch between logger activity marks. Ten minutes or less counts
 * in full, so a locked phone on a rest timer still counts. A longer gap counts
 * as ten minutes. Hiding the tab is not a pause.
 */
export const ACTIVITY_GAP_CREDIT_SECONDS = 10 * 60;

/** How often an open, visible logger marks activity. */
export const ACTIVITY_HEARTBEAT_MS = 30_000;

export type SessionClock = {
  status?: string | null;
  createdAt: Date | string | number;
  updatedAt?: Date | string | number | null;
  finishedAt?: Date | string | number | null;
  elapsedSeconds?: number | null;
  timerStartedAt?: Date | string | number | null;
};

export type SessionElapsedView = {
  seconds: number;
  /** In-progress session still inside the cap. Completed sessions never tick. */
  ticking: boolean;
  /** Anchor is older than the stale window, so the gap is not training time. */
  stale: boolean;
  /** Hit the 4-hour cap. The number is frozen. */
  capped: boolean;
  label: string;
};

function toMs(value: Date | string | number | null | undefined): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function finiteSeconds(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
}

/** MM:SS under an hour, H:MM:SS at an hour and beyond. */
export function formatSessionElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const ss = String(seconds).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

/**
 * Seconds that are safe to keep on a draft. The 4 hour cap and anything
 * longer are a created-to-edit gap, not a clock the member ran.
 */
export function usableStoredElapsed(
  value: number | null | undefined,
  cap = SESSION_DURATION_CAP_SECONDS,
): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const seconds = Math.floor(value);
  if (seconds <= 0 || seconds >= cap) return null;
  return seconds;
}

/**
 * Clock to restore on Resume. A session that already reached the 4 hour cap
 * keeps that capped value. Only a missing or empty clock stays empty.
 */
export function resumeStoredElapsed(
  value: number | null | undefined,
  cap = SESSION_DURATION_CAP_SECONDS,
): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const seconds = Math.floor(value);
  if (seconds <= 0) return null;
  return Math.min(cap, seconds);
}

/** Seconds a single quiet gap contributes. A stale gap contributes nothing. */
export function creditActivityGap(
  gapSeconds: number,
  maxGap = ACTIVITY_GAP_CREDIT_SECONDS,
  staleAfter = STALE_DRAFT_SECONDS,
): number {
  if (!Number.isFinite(gapSeconds) || gapSeconds <= 0) return 0;
  const gap = Math.floor(gapSeconds);
  if (gap >= staleAfter) return 0;
  return Math.min(gap, maxGap);
}

/** Fold one gap into a running total. The 4 hour cap is the backstop. */
export function foldActivityGap(
  elapsedSeconds: number,
  gapSeconds: number,
  cap = SESSION_DURATION_CAP_SECONDS,
): number {
  const base = Number.isFinite(elapsedSeconds) ? Math.max(0, Math.floor(elapsedSeconds)) : 0;
  return Math.min(cap, base + creditActivityGap(gapSeconds));
}

/** Only a draft that was started or resumed may mark activity. A saved partial is view-only. */
export function sessionRecordsActivity(status: string | null | undefined) {
  return status === "draft";
}

/**
 * Move the activity anchor to now and keep the credited gap.
 * A gap past ten minutes stays on the old total until this runs, so the
 * header must call it on visibility, focus, and pageshow instead of waiting
 * for the next heartbeat.
 */
export function wakeActivityClock(elapsedSeconds: number, anchorMs: number, nowMs: number) {
  const gap =
    Number.isFinite(anchorMs) && Number.isFinite(nowMs) ? Math.floor((nowMs - anchorMs) / 1000) : 0;
  return {
    elapsed: foldActivityGap(elapsedSeconds, gap),
    at: Number.isFinite(nowMs) ? nowMs : anchorMs,
  };
}

/** Seconds the header is showing: stored segment plus the open gap since its anchor. */
export function projectedActivitySeconds(elapsed: number, atMs: number, nowMs: number) {
  const base = Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed)) : 0;
  if (!Number.isFinite(atMs) || atMs <= 0 || !Number.isFinite(nowMs)) return base;
  return base + Math.max(0, Math.floor((nowMs - atMs) / 1000));
}

/**
 * A refreshed session can carry an elapsed total captured a few seconds earlier
 * and a new anchor of "now". Adopting that pair drops the live gap and the
 * header jumps backward (06:33, then 06:22, then 06:32). Keep the clock that
 * is further ahead. A newer anchor is adopted only when it does not rewind.
 */
export function activityClockAfterRefresh(input: {
  elapsed: number;
  atMs: number;
  base: number;
  anchorMs: number;
  nowMs: number;
}): { elapsed: number; atMs: number } {
  if (!(input.anchorMs > input.atMs)) {
    return { elapsed: input.elapsed, atMs: input.atMs };
  }
  const current = projectedActivitySeconds(input.elapsed, input.atMs, input.nowMs);
  const incoming = projectedActivitySeconds(input.base, input.anchorMs, input.nowMs);
  if (incoming >= current) return { elapsed: input.base, atMs: input.anchorMs };
  return { elapsed: input.elapsed, atMs: input.atMs };
}

/**
 * Wall-clock gap worth storing. Null when the gap is the cap or a stale draft
 * left open, so finalize and resume do not write 4:00:00.
 */
export function plausibleElapsed(
  start: Date | string | number | null | undefined,
  end: Date | string | number | null | undefined,
  cap = SESSION_DURATION_CAP_SECONDS,
): number | null {
  const from = toMs(start);
  const to = toMs(end);
  if (from == null || to == null) return null;
  const gap = Math.max(0, Math.round((to - from) / 1000));
  if (gap <= 0 || gap >= cap || gap > STALE_DRAFT_SECONDS) return null;
  return gap;
}

export function cappedElapsedSeconds(
  start: Date | string | number | null | undefined,
  end: Date | string | number | null | undefined,
  cap = SESSION_DURATION_CAP_SECONDS,
): number {
  const from = toMs(start);
  const to = toMs(end);
  if (from == null || to == null) return 0;
  return Math.min(cap, Math.max(0, Math.round((to - from) / 1000)));
}

/** Completed sessions saved before the freeze columns existed. */
export function legacyFrozenSeconds(session: SessionClock, cap = SESSION_DURATION_CAP_SECONDS): number {
  const end = session.finishedAt ?? session.updatedAt ?? session.createdAt;
  return cappedElapsedSeconds(session.createdAt, end, cap);
}

export function resolveSessionElapsed(
  session: SessionClock,
  now: Date | number = Date.now(),
  cap = SESSION_DURATION_CAP_SECONDS,
): SessionElapsedView {
  const nowMs = typeof now === "number" ? now : now.getTime();
  const created = toMs(session.createdAt) ?? nowMs;
  const stored = finiteSeconds(session.elapsedSeconds);

  if (session.status === "complete") {
    const seconds = stored != null ? Math.min(stored, cap) : legacyFrozenSeconds(session, cap);
    return {
      seconds,
      ticking: false,
      stale: false,
      capped: false,
      label: formatSessionElapsed(seconds),
    };
  }

  // A stored cap is a real clock. Resume keeps it. The open gap still cannot
  // push the total past four hours.
  const base = stored != null && stored > 0 ? Math.min(stored, cap) : 0;
  const started = toMs(session.timerStartedAt);
  // A finished log reopened as a draft keeps its stored duration. Counting
  // starts again only after the member resumes and timerStartedAt is set.
  // A partial left from an earlier day still follows the stale-draft path.
  if (session.status === "draft" && started == null && base > 0) {
    const seconds = Math.min(base, cap);
    return {
      seconds,
      ticking: false,
      stale: false,
      capped: seconds >= cap,
      label: formatSessionElapsed(seconds),
    };
  }
  const anchor = started ?? created;
  const rawSegment = Math.max(0, Math.floor((nowMs - anchor) / 1000));

  if (rawSegment >= STALE_DRAFT_SECONDS) {
    return {
      seconds: Math.min(base, cap),
      ticking: false,
      stale: true,
      capped: false,
      label: "Paused",
    };
  }

  const segment = creditActivityGap(rawSegment);
  if (base + segment >= cap) {
    return {
      seconds: cap,
      ticking: false,
      stale: false,
      capped: true,
      label: formatSessionElapsed(cap),
    };
  }

  const total = base + segment;
  return {
    seconds: total,
    ticking: true,
    stale: false,
    capped: false,
    label: formatSessionElapsed(total),
  };
}

export function sessionElapsedState(
  view: SessionElapsedView,
  status: string | null | undefined,
): "live" | "paused" | "frozen" | "capped" {
  if (view.ticking) return "live";
  if (view.stale) return "paused";
  if (view.capped && status !== "complete") return "capped";
  return "frozen";
}

function reportedElapsed(value: number | null | undefined, cap: number): number | null {
  const parsed = finiteSeconds(value);
  if (parsed == null) return null;
  return Math.min(cap, parsed);
}

/**
 * Seconds to persist when Save freezes the clock. Never the raw multi-day gap.
 * A resumed draft already has timerStartedAt. A short reported number must not
 * drop the seconds since that anchor.
 */
export function elapsedSecondsToFreeze(
  session: SessionClock,
  now: Date | number,
  reportedSeconds?: number | null,
  cap = SESSION_DURATION_CAP_SECONDS,
): number {
  const reported = reportedElapsed(reportedSeconds, cap);
  const live = resolveSessionElapsed({ ...session, status: "draft" }, now, cap);
  const anchorMs = toMs(session.timerStartedAt);
  const kept = resumeStoredElapsed(session.elapsedSeconds, cap);
  if (anchorMs == null && kept != null) return kept;
  if (anchorMs == null) {
    if (reported == null) return Math.min(live.seconds, cap);
    return reported;
  }
  if (live.stale) {
    const kept = resumeStoredElapsed(session.elapsedSeconds, cap);
    return kept ?? 0;
  }
  const credited = Math.min(live.seconds, cap);
  if (reported == null || reported <= credited) return credited;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const base = resumeStoredElapsed(session.elapsedSeconds, cap) ?? 0;
  const rawGap = Math.max(0, Math.floor((nowMs - anchorMs) / 1000));
  const wall = Math.min(cap, base + rawGap);
  // A gap past ten minutes that the logger posted as the wall clock is idle
  // time. An explicit round duration is not close to that wall.
  if (rawGap > ACTIVITY_GAP_CREDIT_SECONDS && Math.abs(reported - wall) <= 60) return credited;
  return reported;
}

export function freezeElapsedOnSave(
  session: SessionClock,
  now: Date,
  reportedSeconds?: number | null,
): { finishedAt: Date; elapsedSeconds: number; timerStartedAt: null } {
  if (
    session.status === "complete" &&
    session.finishedAt != null &&
    session.elapsedSeconds != null &&
    Number.isFinite(session.elapsedSeconds)
  ) {
    const stored = Math.min(
      SESSION_DURATION_CAP_SECONDS,
      Math.max(0, Math.floor(session.elapsedSeconds)),
    );
    const reported = reportedElapsed(reportedSeconds, SESSION_DURATION_CAP_SECONDS);
    // A longer round save replaces the frozen total. A shorter one must not.
    const elapsedSeconds = reported != null && reported > stored ? reported : stored;
    return {
      finishedAt: new Date(session.finishedAt),
      elapsedSeconds,
      timerStartedAt: null,
    };
  }
  return {
    finishedAt: now,
    elapsedSeconds: elapsedSecondsToFreeze(session, now, reportedSeconds),
    timerStartedAt: null,
  };
}
