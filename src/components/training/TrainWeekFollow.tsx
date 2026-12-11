"use client";

import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useState,
  useTransition,
  type ReactElement,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { TrainDayChangeContext, TrainWeekChangeContext, type WeekChange } from "@/components/training/WeekStrip";
import { WorkoutMoveProvider } from "@/components/training/WorkoutMove";
import type { MoveDayChoice } from "@/lib/week-plan";
import type { PlanWeekday } from "@/lib/week-plan-swaps";
import { neighborWeekDayParams, sameWeekdayDayParam, trainDayHref, type CarouselChipDay } from "@/lib/week-carousel";
import { prefetchWeekRoute, scheduleWeekPrefetch, type WeekPrefetchRouter } from "@/lib/week-prefetch";

export type TrainMoveBundle = {
  editable: boolean;
  days: MoveDayChoice[];
};

/**
 * The swiped week's plan is already rendered. Snapping updates ?day=
 * without asking the server for that day again.
 */
export function replaceTrainSearch(
  pathname: string,
  dayParam: string,
  level: string | null,
) {
  const href = trainDayHref(
    pathname,
    typeof window === "undefined" ? "" : window.location.search,
    dayParam,
    level,
  );
  window.history.replaceState(null, "", href);
  return href;
}

function panelDay(child: ReactNode) {
  if (!isValidElement(child)) return null;
  const props = child.props as { "data-train-day"?: string };
  return props["data-train-day"] ?? null;
}

function panelWeek(child: ReactNode) {
  if (!isValidElement(child)) return null;
  const props = child.props as { "data-train-panel"?: string };
  return props["data-train-panel"] ?? null;
}

export function TrainWeekFollow({
  initialWeekStart,
  level,
  moves,
  pullOrigins = {},
  todayWeekStart,
  todayWeekday,
  intentSeqs = {},
  weeks = [],
  selectedDay = "",
  children,
}: {
  initialWeekStart: string;
  level: string | null;
  moves: Record<string, TrainMoveBundle>;
  pullOrigins?: Record<string, { weekStart: string; weekday: PlanWeekday }>;
  todayWeekStart?: string;
  todayWeekday?: string;
  /** Highest accepted move/undo sequence per session. Later clicks outrank it. */
  intentSeqs?: Record<string, number>;
  weeks?: readonly { weekStart: string; days: readonly CarouselChipDay[] }[];
  /** Civil day the page opened on. Prefetch follows a later chip tap via the URL. */
  selectedDay?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [weekStart, setWeekStart] = useState(initialWeekStart);
  const [trackedWeek, setTrackedWeek] = useState(initialWeekStart);
  if (initialWeekStart !== trackedWeek) {
    setTrackedWeek(initialWeekStart);
    setWeekStart(initialWeekStart);
  }
  const move = moves[weekStart];
  const searchParams = useSearchParams();
  const urlDay = searchParams.get("day");
  const renderedDays = new Set<string>();
  Children.forEach(children, (child) => {
    const day = panelDay(child);
    if (day) renderedDays.add(day);
  });
  // The URL wins when that day's plan is already on the page (chip tap, Back).
  const visibleDay = urlDay && renderedDays.has(urlDay) ? urlDay : selectedDay;
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const selected =
      (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("day") : null) ||
      selectedDay;
    if (!selected) return;
    const targets = new Set(neighborWeekDayParams(selected));
    const index = weeks.findIndex((week) => week.weekStart === weekStart);
    const around =
      index >= 0
        ? index
        : weeks.findIndex((week) => week.days.some((day) => day.dayParam === selected));
    for (const neighbor of [weeks[around - 1], weeks[around + 1]]) {
      if (!neighbor) continue;
      targets.add(sameWeekdayDayParam(weeks, neighbor, selected));
    }
    const search = typeof window === "undefined" ? "" : window.location.search;
    const hrefs = [...targets]
      .filter((day) => day && day !== selected)
      .map((day) => trainDayHref(pathname, search, day, level));
    return scheduleWeekPrefetch(hrefs, (href) =>
      prefetchWeekRoute(router as unknown as WeekPrefetchRouter, href),
    );
  }, [level, pathname, router, selectedDay, urlDay, weekStart, weeks]);

  /** Chip tap on a day whose plan is already rendered: switch here, no server trip. */
  function selectDay(dayParam: string) {
    if (!renderedDays.has(dayParam)) return false;
    if (typeof window === "undefined") return false;
    const href = trainDayHref(pathname, window.location.search, dayParam, level);
    if (dayParam !== urlDay) window.history.pushState(null, "", href);
    return true;
  }

  function onWeekChange(week: WeekChange) {
    const rendered =
      typeof document !== "undefined" &&
      document.querySelector(`[data-train-panel="${week.weekStart}"]`);
    if (rendered || week.preserveUrl) setWeekStart(week.weekStart);
    if (week.preserveUrl) return;
    const href = replaceTrainSearch(pathname, week.dayParam, level);
    if (rendered) return;
    startTransition(() => {
      router.replace(href);
    });
  }

  const panels = Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    const panel = panelWeek(child);
    if (!panel) return child;
    const day = panelDay(child);
    const visible = panel === weekStart && (!day || day === visibleDay);
    return cloneElement(child as ReactElement<{ hidden?: boolean; inert?: boolean }>, {
      hidden: visible ? undefined : true,
      inert: visible ? undefined : true,
    });
  });

  return (
    <TrainWeekChangeContext.Provider value={onWeekChange}>
      <TrainDayChangeContext.Provider value={{ select: selectDay, day: urlDay && renderedDays.has(urlDay) ? urlDay : null }}>
      <WorkoutMoveProvider
        editable={Boolean(move?.editable)}
        weekStart={weekStart}
        days={move?.days ?? []}
        pullOrigins={pullOrigins}
        weekDays={moves}
        todayWeekStart={todayWeekStart}
        todayWeekday={todayWeekday}
        intentFloor={intentSeqs}
        onCommitted={() => {
          router.refresh();
        }}
      >
        <div className="relative">
          {panels}
          {isPending ? (
            <div
              data-train-week-loading
              aria-busy="true"
              className="absolute inset-0 z-10 bg-background/80 p-1"
            >
              <p className="font-display text-xs uppercase tracking-wide text-accent">Loading week</p>
              <div className="mt-3 h-40 animate-pulse rounded-[1.75rem] bg-line" />
            </div>
          ) : null}
        </div>
      </WorkoutMoveProvider>
      </TrainDayChangeContext.Provider>
    </TrainWeekChangeContext.Provider>
  );
}
