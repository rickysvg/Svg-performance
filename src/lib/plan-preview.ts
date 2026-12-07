import {
  mesoBlockForWeekIndex,
  strengthDayNumberForWeek,
  type MesoBlock,
} from "@/lib/mesocycle";
import { planWeekIndex } from "@/lib/week-plan";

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
}): { weekIndex: number; dayNumber: number; block: MesoBlock } {
  const weekIndex =
    input.campWeekIndex != null && Number.isFinite(input.campWeekIndex)
      ? Math.max(0, Math.floor(input.campWeekIndex))
      : planWeekIndex(input.date, input.timeZone, input.anchor);
  return {
    weekIndex,
    dayNumber: strengthDayNumberForWeek(input.openedDayNumber, weekIndex),
    block: mesoBlockForWeekIndex(weekIndex),
  };
}
