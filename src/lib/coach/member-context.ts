import { formatDateOnly } from "@/lib/date-only";
import { FOCUS_OPTIONS, GOAL_OPTIONS, WEEKDAYS } from "@/lib/constants";
import { disciplineLabel } from "@/lib/fight-disciplines";
import { daysBetweenKeys, getFightCampRow } from "@/lib/fight-camp";
import { assignWeek, type DayRole, type TrainingWeekday } from "@/lib/member-plan";
import { getProfileForUser, timeZoneForUser } from "@/lib/profile";
import { dayKey, APP_TIMEZONE } from "@/lib/timezone";
import { sessionCountDay } from "@/lib/performed-at";
import { listRecentSessionsForUser } from "@/lib/workouts";

const LIMIT_CAP = 180;

/**
 * Fields the model is allowed to see. Name, email, and phone are accepted
 * on the input only so a caller can prove they are dropped.
 */
export type MemberContextInput = {
  displayName?: string | null;
  email?: string | null;
  name?: string | null;
  phone?: string | null;
  phoneE164?: string | null;
  experienceLevel?: string | null;
  primaryFocus?: string | null;
  trainingEmphasis?: string | null;
  goals?: string | null;
  goalKey?: string | null;
  sessionsPerWeek?: number | null;
  weeklyAvailability?: string[] | null;
  trainingLimitations?: string | null;
  competitionStatus?: string | null;
  laneTopic?: string | null;
  laneArt?: string | null;
  currentWeightLb?: number | null;
  stance?: string | null;
  daysOut?: number | null;
  weekPlan?: string | null;
  recentTraining?: string | null;
  camp?: {
    status?: string | null;
    weightClass?: string | null;
    fightDate?: string | null;
    discipline?: string | null;
  } | null;
};

function focusLabel(value?: string | null) {
  const found = FOCUS_OPTIONS.find((item) => item.value === value);
  return found?.label || value?.trim() || "";
}

function goalLabel(input: MemberContextInput) {
  const written = input.goals?.trim() || "";
  if (written) return written;
  return GOAL_OPTIONS.find((item) => item.value === input.goalKey)?.label || "";
}

function clip(value: string, max = LIMIT_CAP) {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max).replace(/\s+\S*$/, "").trim()}…`;
}

/** One clear stance mention wins. Two different mentions stay unknown. */
export function stanceFromNotes(...parts: Array<string | null | undefined>): string {
  const blob = parts.filter((part) => part && part.trim()).join(" ");
  const hits = [
    /\bsouthpaw\b/i.test(blob) ? "southpaw" : "",
    /\borthodox\b/i.test(blob) ? "orthodox" : "",
    /\bswitch(?:\s|-)?stance\b|\bswitch hitter\b/i.test(blob) ? "switch" : "",
  ].filter(Boolean);
  return hits.length === 1 ? hits[0] : "";
}

export function formatWeekPlanLine(roles: Record<TrainingWeekday, DayRole>): string {
  return WEEKDAYS.map((day) => {
    const role = roles[day];
    const bits: string[] = [];
    if (role.lift) bits.push(role.lift);
    if (role.cardio === "hard-bike") bits.push("bike");
    else if (role.cardio) bits.push(role.cardio);
    if (role.gpp) bits.push("gpp");
    if (role.outside?.kind === "sparring") bits.push("spar");
    else if (role.outside?.kind === "class") bits.push("class");
    if (!bits.length && role.mobility) bits.push("mobility");
    if (!bits.length) bits.push("off");
    return `${day.slice(0, 3)} ${bits.join("+")}`;
  }).join(", ");
}

export function formatRecentTraining(
  sessions: Array<{ performedAt: Date; title: string; status?: string | null }>,
  timeZone = APP_TIMEZONE,
): string {
  const done = sessions
    .filter((row) => !row.status || row.status === "complete" || row.status === "partial")
    .slice(0, 3);
  if (done.length === 0) return "Recent training: none logged.";
  const bits = done.map((row) => {
    const day = sessionCountDay(row, timeZone);
    const title = row.title.trim().replace(/\s+/g, " ").slice(0, 48);
    return `${day} ${title}`;
  });
  return `Recent training: ${bits.join("; ")}.`;
}

function weightText(lb?: number | null) {
  if (lb == null || !Number.isFinite(lb) || lb <= 0) return "Current weight: not on file.";
  const rounded = Math.round(lb * 10) / 10;
  const shown = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `Current weight: ${shown} lbs.`;
}

function daysPhrase(days?: number | null) {
  if (days == null || !Number.isFinite(days)) return "";
  const count = Math.trunc(days);
  if (count > 0) return `${count} days out`;
  if (count === 0) return "fight day";
  return "fight date has passed";
}

/**
 * Compact profile for every coach turn.
 * Includes weight and camp facts when they are stored.
 * Never includes a name, email, or phone, even if those fields are passed in.
 * Does not include calorie targets.
 */
export function formatMemberContext(input: MemberContextInput): string {
  const level = input.experienceLevel?.trim() || "unknown";
  const focus = focusLabel(input.primaryFocus);
  const emphasis = input.trainingEmphasis?.trim() || "";
  const arts = [input.laneArt?.trim(), focus].filter(Boolean);
  const uniqueArts = [...new Set(arts)];
  const goal = goalLabel(input);
  const days =
    input.sessionsPerWeek && input.sessionsPerWeek > 0
      ? `${input.sessionsPerWeek} days/week`
      : "days/week not set";
  const available = (input.weeklyAvailability ?? []).filter(Boolean);
  const limits = input.trainingLimitations?.trim()
    ? clip(input.trainingLimitations)
    : "none on file";
  const stance = input.stance?.trim() || "";
  const lines = [
    `Level: ${level}.`,
    stance ? `Stance: ${stance}.` : "Stance: not on file.",
    uniqueArts.length ? `Art / training focus: ${uniqueArts.join(", ")}.` : "Art / training focus: not set.",
    emphasis ? `Training emphasis: ${emphasis}.` : "",
    goal ? `Goal: ${clip(goal, 120)}.` : "Goal: not set.",
    `Schedule: ${days}${available.length ? ` (${available.join(", ")})` : ""}.`,
    input.weekPlan?.trim() ? `This week: ${clip(input.weekPlan, 240)}.` : "This week: not on file.",
    input.recentTraining?.trim() ? clip(input.recentTraining, 240) : "Recent training: none logged.",
    `Injury notes: ${limits}.`,
    weightText(input.currentWeightLb),
  ];
  const status = input.competitionStatus?.trim();
  if (status && status !== "none") lines.push(`Competition: ${status}.`);
  const camp = input.camp;
  const weightClass = camp?.weightClass?.trim() || "";
  const fightDate = camp?.fightDate?.trim() || "";
  lines.push(weightClass ? `Weight class: ${weightClass}.` : "Weight class: not on file.");
  if (camp && (camp.status || fightDate || weightClass)) {
    const discipline = camp.discipline ? disciplineLabel(camp.discipline) || camp.discipline : "";
    const bits = [
      camp.status?.trim() || "",
      discipline,
      weightClass ? `weight class ${weightClass}` : "",
      fightDate ? `fight date ${fightDate}` : "",
      daysPhrase(input.daysOut),
    ].filter(Boolean);
    lines.push(`Fight camp: ${bits.join(", ")}.`);
  } else {
    lines.push("Fight camp: none on file.");
  }
  lines.push(
    "Use a stored weight or class when it is on file. Do not invent a missing number. Do not build a meal plan from stored weight. If a needed fact says not on file, ask one short follow-up.",
  );
  return lines.filter(Boolean).join(" ");
}

export async function loadMemberContext(
  userId: string,
  lane?: { topic?: string; art?: string },
): Promise<string> {
  try {
    const [profile, camp, timeZone] = await Promise.all([
      getProfileForUser(userId),
      getFightCampRow(userId).catch(() => null),
      timeZoneForUser(userId).catch(() => "UTC"),
    ]);
    const today = dayKey(new Date(), timeZone);
    const campDate = camp?.fightDateKey?.trim() || "";
    const profileDate = formatDateOnly(profile?.nextFightDate);
    const fightDate = campDate || profileDate;
    const daysOut = /^\d{4}-\d{2}-\d{2}$/.test(fightDate)
      ? daysBetweenKeys(today, fightDate)
      : null;
    const weekPlan = profile
      ? formatWeekPlanLine(
          assignWeek({
            trainingFocus: profile.trainingFocus,
            liftDaysPerWeek: profile.liftDaysPerWeek,
            experienceLevel: profile.experienceLevel,
            outsideTraining: profile.outsideTraining,
          }),
        )
      : "";
    let recentTraining = "Recent training: not on file.";
    try {
      const sessions = await listRecentSessionsForUser(userId, 8);
      recentTraining = formatRecentTraining(sessions, timeZone);
    } catch {
      recentTraining = "Recent training: not on file.";
    }
    return formatMemberContext({
      experienceLevel: profile?.experienceLevel,
      primaryFocus: profile?.primaryFocus,
      trainingEmphasis: profile?.trainingEmphasis,
      goals: profile?.goals,
      goalKey: profile?.goalKey,
      sessionsPerWeek: profile?.sessionsPerWeek,
      weeklyAvailability: profile?.weeklyAvailability,
      trainingLimitations: profile?.trainingLimitations,
      competitionStatus: profile?.competitionStatus,
      currentWeightLb: profile?.currentWeight,
      stance: stanceFromNotes(profile?.goals, profile?.trainingLimitations),
      daysOut,
      weekPlan,
      recentTraining,
      laneTopic: lane?.topic,
      laneArt: lane?.art,
      camp:
        camp || fightDate
          ? {
              status: camp?.status || (fightDate ? "none" : ""),
              weightClass: camp?.weightClass,
              fightDate,
              discipline: camp?.discipline,
            }
          : null,
    });
  } catch {
    return formatMemberContext({ laneTopic: lane?.topic, laneArt: lane?.art });
  }
}
