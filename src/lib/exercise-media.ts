import { bikeSessionForLogger, bikeWorkSecondsPerSet, isBikeIntervalName } from "@/lib/bike-sessions";
import {
  formatClock,
  isDurationMode,
  parseDurationSeconds,
  resolveLogMode,
} from "@/lib/exercise-log-mode";
import { convertLoad, isLoadUnit, roundLoadForInput } from "@/lib/units";

export type EquipmentId =
  | "barbell"
  | "bench"
  | "cable"
  | "dumbbell"
  | "machine"
  | "kettlebell"
  | "band"
  | "bodyweight"
  | "pull-up"
  | "jump-rope"
  | "bike"
  | "sled"
  | "bag"
  | "pads";

export type EquipmentChip = {
  id: EquipmentId;
  label: string;
};

export const EQUIPMENT_CHIPS: Record<EquipmentId, EquipmentChip> = {
  barbell: { id: "barbell", label: "Barbell" },
  bench: { id: "bench", label: "Bench" },
  cable: { id: "cable", label: "Cable" },
  dumbbell: { id: "dumbbell", label: "Dumbbell" },
  machine: { id: "machine", label: "Machine" },
  kettlebell: { id: "kettlebell", label: "Kettlebell" },
  band: { id: "band", label: "Band" },
  bodyweight: { id: "bodyweight", label: "Bodyweight" },
  "pull-up": { id: "pull-up", label: "Pull-up bar" },
  "jump-rope": { id: "jump-rope", label: "Jump rope" },
  bike: { id: "bike", label: "Bike" },
  sled: { id: "sled", label: "Sled" },
  bag: { id: "bag", label: "Heavy bag" },
  pads: { id: "pads", label: "Pads" },
};

const STRENGTH_NAME_EQUIPMENT: Record<string, EquipmentId[]> = {
  "Goblet squat": ["dumbbell"],
  "Romanian deadlift": ["dumbbell", "barbell"],
  "Reverse lunge": ["dumbbell"],
  "Squat jump": ["bodyweight"],
  "Squat jump or box step-up": ["bodyweight"],
  "Front plank": ["bodyweight"],
  "Dumbbell bench press": ["dumbbell", "bench"],
  "Barbell bench press": ["barbell", "bench"],
  "One-arm row": ["dumbbell", "bench"],
  "Overhead press": ["barbell", "dumbbell"],
  "Face pull": ["cable"],
  "Band pull-apart": ["band"],
  "Band pull-apart or face pull": ["band", "cable"],
  "Farmer carry": ["dumbbell"],
  "Kettlebell swing": ["kettlebell"],
  "Kettlebell swing or hip hinge": ["kettlebell"],
  "Chin-up": ["pull-up"],
  "Chin-up, band-assist, or lat pulldown": ["pull-up", "band", "machine"],
  "Lat pulldown": ["cable"],
  "Lateral bound": ["bodyweight"],
  "Lateral bound or side step-over": ["bodyweight"],
  "Jump rope": ["jump-rope"],
  "Jump rope intervals": ["jump-rope"],
  "Jump rope or easy bike intervals": ["jump-rope", "bike"],
  "Cable woodchop": ["cable"],
  "Cable Pallof press": ["cable"],
  "Assault bike intervals": ["bike"],
  "Daru alactic power bike": ["bike"],
  "Jamieson tempo bike": ["bike"],
  "Daru 75% endurance bike": ["bike"],
  "Jamieson cardiac output bike": ["bike"],
  "Leon Edwards 10/20 bike finisher": ["bike"],
  "Trap-bar deadlift": ["barbell"],
  "Floor press": ["dumbbell", "bench"],
  "Landmine press": ["barbell"],
  "Rotational med-ball throw": ["bodyweight"],
  "Med-ball chest pass": ["bodyweight"],
  "Sled push": ["sled"],
  "Sled hamstring drag": ["sled"],
  "Farmer's carry": ["dumbbell"],
  "Banded kettlebell swing": ["kettlebell", "band"],
  "Neck extension hold": ["bodyweight"],
  "Neck isometric matrix": ["bodyweight", "band"],
  "Banded DB front-rack march": ["dumbbell", "band"],
  "Bent-over DB shrug": ["dumbbell"],
  "Side plank": ["bodyweight"],
};

const SKILL_NAME_EQUIPMENT: Record<string, EquipmentId[]> = {
  "Jab–cross (1–2)": ["bag"],
  "Low kick (roundhouse)": ["bag"],
  "Hands to low-kick combo": ["bag"],
  "Teep (push kick)": ["bag"],
  "Double-collar clinch posture": ["bag", "pads"],
  "Straight knee (clinch)": ["bag", "pads"],
  "Alternate knee rhythm": ["bag"],
  "Exit the clinch / frame": ["bodyweight"],
  "Boxing jab": ["bag"],
  "Lead hook": ["bag"],
  "1-2-3 bag rounds": ["bag"],
  "Mount / high-posture hold": ["bodyweight"],
  "Short punch from mount": ["bag"],
  "Hip drive + post": ["bodyweight"],
  "Ground-and-pound burst": ["bag"],
  "Level change (penetration step)": ["bodyweight"],
  "Double-leg entry": ["bodyweight"],
  Sprawl: ["bodyweight"],
  "Shot–sprawl reset": ["bodyweight"],
  "Closed guard posture break": ["bodyweight"],
  "Hip escape (shrimp)": ["bodyweight"],
  "Closed guard hip tilt": ["bodyweight"],
  "Frame and recover": ["bodyweight"],
};

const NAME_EQUIPMENT: Record<string, EquipmentId[]> = {
  ...STRENGTH_NAME_EQUIPMENT,
  ...SKILL_NAME_EQUIPMENT,
};

export function exerciseSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

export function exerciseThumbSrc(name: string) {
  return `/exercise-thumbs/${exerciseSlug(name)}.svg`;
}

export function fallbackThumbSrc() {
  return "/exercise-thumbs/fallback.svg";
}

export function equipmentForExercise(name: string): EquipmentId[] {
  const exact = NAME_EQUIPMENT[name];
  if (exact) return exact;
  const lower = name.toLowerCase();
  const found: EquipmentId[] = [];
  if (/\bbarbell\b/.test(lower)) found.push("barbell");
  if (/\bbench\b/.test(lower)) found.push("bench");
  if (/\bcable\b|\blat pulldown\b/.test(lower)) found.push("cable");
  if (/\bdumbbell\b/.test(lower)) found.push("dumbbell");
  if (/\bmachine\b/.test(lower)) found.push("machine");
  if (/\bkettlebell\b/.test(lower)) found.push("kettlebell");
  if (/\bband\b/.test(lower)) found.push("band");
  if (/\bpull-?up\b|\bchin-?up\b/.test(lower)) found.push("pull-up");
  if (/\bjump rope\b/.test(lower)) found.push("jump-rope");
  if (/\bbike\b/.test(lower)) found.push("bike");
  if (/\bsled\b/.test(lower)) found.push("sled");
  if (/\bbag\b/.test(lower)) found.push("bag");
  if (/\bpad\b|\bmitt\b/.test(lower)) found.push("pads");
  if (/\bhand weights?\b|\bweighted shadow\b|\bgoblet\b|\blunge\b/.test(lower)) found.push("dumbbell");
  if (found.length === 0) found.push("bodyweight");
  return found;
}

export function equipmentForExercises(names: string[]): EquipmentChip[] {
  const seen = new Set<EquipmentId>();
  const chips: EquipmentChip[] = [];
  for (const name of names) {
    for (const id of equipmentForExercise(name)) {
      if (seen.has(id)) continue;
      seen.add(id);
      chips.push(EQUIPMENT_CHIPS[id]);
    }
  }
  return chips;
}

export const DEMO_EXERCISE_NAMES = Object.keys(STRENGTH_NAME_EQUIPMENT);

export { plannedSetLine } from "@/lib/exercise-log-mode";

const WORK_SECONDS_PER_SET = 40;
const TRANSITION_SECONDS = 30;

export function estimateSessionMinutes(
  exercises: Array<{ sets: number; restSeconds: number; reps?: string; logMode?: string; name?: string }>,
) {
  if (exercises.length === 0) return 0;
  const seconds = exercises.reduce((total, exercise) => {
    const sets = Math.max(0, exercise.sets);
    const rest = Math.max(0, exercise.restSeconds);
    const timed = isDurationMode(resolveLogMode(exercise));
    const work = isBikeIntervalName(exercise.name ?? "")
      ? bikeWorkSecondsPerSet(
          bikeSessionForLogger(exercise.name ?? "", {
            reps: exercise.reps,
            restSeconds: exercise.restSeconds,
          }) ?? undefined,
        )
      : timed
        ? parseDurationSeconds(exercise.reps ?? "") ?? WORK_SECONDS_PER_SET
        : WORK_SECONDS_PER_SET;
    return total + sets * (work + rest) + TRANSITION_SECONDS;
  }, 0);
  return Math.max(1, Math.round(seconds / 60));
}

export function sessionKindLabel(input: { title: string; focus: string }) {
  const text = `${input.title} ${input.focus}`.toLowerCase();
  if (
    /bag|clinch|knee|ground-and-pound|guard|sprawl|shot|jab-cross-hook|martial|skill/.test(
      text,
    )
  ) {
    return "Skill";
  }
  if (
    /condition|interval|cardio|gas tank|assault bike|air bike|gpp|alactic|cardiac|tempo bike|endurance bike|bike finisher/.test(
      text,
    )
  ) {
    return "Conditioning";
  }
  return "Strength";
}

export function exerciseCountLabel(count: number) {
  return `${count} Exercise${count === 1 ? "" : "s"}`;
}

/** Prescribed rest for the logger row. Whole minutes stay in minutes; 90s stays "90s". */
/** Override from a swap wins, then the saved slot, then the plan, then the mode fallback. */
export function prescribedRestSeconds(input: {
  override?: number | null;
  slot?: number | null;
  planned?: number | null;
  fallback: number;
}) {
  for (const value of [input.override, input.slot, input.planned]) {
    if (value != null && Number.isFinite(value)) return value;
  }
  return input.fallback;
}

export function restBannerSeconds(seconds: number) {
  const total = Math.round(seconds);
  if (total >= 60 && total % 60 === 0) {
    const minutes = total / 60;
    return `${minutes} min`;
  }
  return `${total}s`;
}

function previousLoadText(loadValue: number, loadUnit: string) {
  const from = isLoadUnit(loadUnit) ? loadUnit : "lb";
  const inLb = roundLoadForInput(convertLoad(loadValue, from, "lb"));
  const amount = Number.isInteger(inLb) ? String(inLb) : inLb.toFixed(1);
  return `${amount} lbs`;
}

export type PreviousMeasurement = "reps" | "time" | "distance";

/**
 * Previous must match how the exercise is logged today. An old 90/90 hip
 * switch row saved as 240 seconds is not a previous rep count, so it is
 * dropped instead of showing "4:00" next to a Reps box.
 * Fields from the other measurement are cleared so the label and a
 * "use previous" tap only carry what fits the current row.
 */
export function previousForMeasurement<
  T extends {
    reps: number | null;
    loadValue: number | null;
    durationSeconds?: number | null;
    logMode?: string | null;
  },
>(previous: T | null | undefined, measurement: PreviousMeasurement): T | null {
  if (!previous) return null;
  const hasDuration = previous.durationSeconds != null && previous.durationSeconds > 0;
  const hasReps = previous.reps != null;
  if (measurement === "time") {
    if (!hasDuration) return null;
    return { ...previous, reps: null };
  }
  // Reps and distance (meters are stored in reps).
  if (!hasReps) {
    // A load with no count still reads as a load. A bare duration does not.
    if (previous.loadValue != null && !hasDuration) return previous;
    return null;
  }
  return hasDuration ? { ...previous, durationSeconds: null } : previous;
}

export function previousSetLabel(input: {
  reps: number | null;
  loadValue: number | null;
  loadUnit: string;
  logMode?: string | null;
  durationSeconds?: number | null;
  /** Kept on the set for history. The Previous column does not print it. */
  rir?: string | null;
} | null) {
  if (!input) return "—";
  const clock =
    input.durationSeconds != null && input.durationSeconds > 0
      ? formatClock(input.durationSeconds)
      : null;
  if (clock && input.loadValue != null) {
    return `${clock} × ${previousLoadText(input.loadValue, input.loadUnit)}`;
  }
  if (clock) return clock;
  if (input.reps != null && input.logMode === "load_timed") {
    const meters = `${input.reps} m`;
    if (input.loadValue != null) return `${meters} × ${previousLoadText(input.loadValue, input.loadUnit)}`;
    return meters;
  }
  if (input.reps != null && input.loadValue != null) {
    return `${input.reps} × ${previousLoadText(input.loadValue, input.loadUnit)}`;
  }
  if (input.reps != null) return `${input.reps} reps`;
  if (input.loadValue != null) return previousLoadText(input.loadValue, input.loadUnit);
  if (input.logMode === "timed_round") return "Done";
  return "—";
}
