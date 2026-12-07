import {
  buildCampSnapshot,
  campPlanWeekIndex,
  type CampPhase,
  type CampTemplateWeeks,
} from "@/lib/fight-camp";
import {
  mesoBlockForWeekIndex,
  strengthDayNumberForWeek,
  type MesoBlock,
} from "@/lib/mesocycle";
import { isTestingWeekIndex } from "@/lib/training-cycle";
import { planWeekIndex } from "@/lib/week-plan";

/**
 * Camp week for one civil date. Fight week is the taper. Camp week 1 (and every
 * 8th camp week) is a test week. Pre-camp keeps the normal calendar week.
 */
export function campPlanFromDate(input: {
  fightDateKey: string;
  templateWeeks: CampTemplateWeeks;
  dateKey: string;
  weightClass?: string;
}) {
  const snapshot = buildCampSnapshot({
    fightDateKey: input.fightDateKey,
    templateWeeks: input.templateWeeks,
    todayKey: input.dateKey,
    discipline: "",
    weightClass: input.weightClass ?? "155",
  });
  const weekIndex = campPlanWeekIndex(snapshot);
  return {
    phase: snapshot.phase,
    weekIndex,
    fightWeek: snapshot.phase === "taper",
    testing: weekIndex != null && isTestingWeekIndex(weekIndex),
  };
}

/**
 * Block and program day for a plan preview.
 * Uses the same week index as the calendar for that civil date: camp week when
 * camp owns the date, otherwise weeks since the member started.
 */
export function previewPlanForDate(input: {
  openedDayNumber: number;
  date: Date;
  timeZone: string;
  anchor?: Date | null;
  campWeekIndex?: number | null;
  campPhase?: CampPhase | null;
}): {
  weekIndex: number;
  dayNumber: number;
  block: MesoBlock;
  campPhase: CampPhase | null;
  fightWeek: boolean;
  testing: boolean;
} {
  const campOwns =
    input.campPhase != null &&
    input.campPhase !== "pre-camp" &&
    input.campPhase !== "complete" &&
    input.campWeekIndex != null &&
    Number.isFinite(input.campWeekIndex);
  const weekIndex = campOwns
    ? Math.max(0, Math.floor(input.campWeekIndex!))
    : planWeekIndex(input.date, input.timeZone, input.anchor);
  return {
    weekIndex,
    dayNumber: strengthDayNumberForWeek(input.openedDayNumber, weekIndex),
    block: mesoBlockForWeekIndex(weekIndex),
    campPhase: campOwns ? input.campPhase! : null,
    fightWeek: campOwns && input.campPhase === "taper",
    testing: isTestingWeekIndex(weekIndex),
  };
}
