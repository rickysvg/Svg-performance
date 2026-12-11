import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDatabase } from "./helpers";
import { zonedCivilToUtc } from "@/lib/timezone";
import { buildTrainingStreak } from "@/lib/streaks";
import {
  MOBILITY_STREAK_MIN_SECONDS,
  drillDefaults,
  estimateSecondsForRows,
  getMobilityRoutine,
  routineRowCount,
  completedDrillKeys,
} from "@/lib/mobility";
import { saveMobilitySession } from "@/lib/mobility-store";
import {
  getMobilitySummary,
  listRecentMobilitySessions,
  mobilitySessionCounts,
  mobilitySessionCountsForStreak,
  mobilityStreakInstants,
  summarizeMobility,
} from "@/lib/mobility-stats";
import { getWeeklyWrapped } from "@/lib/wrapped";
import { getCompanionProgress } from "@/lib/progress-companion";
import { listMemberTrendsForStaff } from "@/lib/reports";
import { listMembersNeedingWeeklyComment } from "@/lib/member-activity";
import { saveMobilityLogAction } from "@/app/actions/mobility";
import { requireUserOrThrow } from "@/lib/session";

vi.mock("@/lib/session", () => ({
  getCurrentUser: vi.fn(),
  requireUserOrThrow: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const TZ = "America/Denver";
// Wednesday 2026-12-09, noon Mountain. The week runs Mon Dec 7 to Sun Dec 13.
const NOW = zonedCivilToUtc(2026, 12, 9, TZ);
const AT = new Date(NOW.getTime() + 12 * 3_600_000);
const LAST_WEEK = new Date(AT.getTime() - 8 * 86_400_000);

function formFor(routineId: string, fields: Record<string, string>) {
  const form = new FormData();
  form.set("routineId", routineId);
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

async function runAction(form: FormData) {
  try {
    await saveMobilityLogAction({}, form);
    return { redirect: "", error: "" };
  } catch (error) {
    const message = (error as Error).message;
    if (message.startsWith("REDIRECT:")) return { redirect: message.slice(9), error: "" };
    throw error;
  }
}

describe("mobility stats (pure)", () => {
  it("counts saved complete and partial sessions, not empty or draft rows", () => {
    expect(mobilitySessionCounts({ status: "complete", durationSeconds: 600 })).toBe(true);
    expect(mobilitySessionCounts({ status: "partial", durationSeconds: 120 })).toBe(true);
    expect(mobilitySessionCounts({ status: "draft", durationSeconds: 600 })).toBe(false);
    expect(mobilitySessionCounts({ status: "complete", durationSeconds: 0 })).toBe(false);
  });

  it("keeps the streak minimum at 5 minutes so one listed routine counts", () => {
    expect(MOBILITY_STREAK_MIN_SECONDS).toBe(300);
    expect(mobilitySessionCountsForStreak({ status: "complete", durationSeconds: 299 })).toBe(false);
    expect(mobilitySessionCountsForStreak({ status: "complete", durationSeconds: 300 })).toBe(true);
    expect(mobilitySessionCountsForStreak({ status: "partial", durationSeconds: 900 })).toBe(true);
  });

  it("summarizes this week and all time in minutes", () => {
    const summary = summarizeMobility(
      [
        { status: "complete", performedAt: AT, durationSeconds: 600, routineId: "cooldown" },
        { status: "partial", performedAt: AT, durationSeconds: 150, routineId: "cooldown" },
        { status: "complete", performedAt: LAST_WEEK, durationSeconds: 900, routineId: "upper-back" },
        { status: "draft", performedAt: AT, durationSeconds: 900 },
      ],
      NOW,
      TZ,
    );
    expect(summary.weekSessions).toBe(2);
    expect(summary.weekMinutes).toBe(13);
    expect(summary.allSessions).toBe(3);
    expect(summary.allMinutes).toBe(28);
    expect(summary.lastRoutineId).toBe("cooldown");
  });

  it("makes one streak day per local date and ignores short sessions", () => {
    const days = mobilityStreakInstants(
      [
        { status: "complete", performedAt: AT, durationSeconds: 600 },
        { status: "complete", performedAt: new Date(AT.getTime() + 3_600_000), durationSeconds: 600 },
        { status: "complete", performedAt: LAST_WEEK, durationSeconds: 100 },
      ],
      TZ,
    );
    expect(days).toHaveLength(1);
  });

  it("keeps a streak alive on a scheduled day when only mobility was done", () => {
    const prefs = { primaryFocus: "mma", weeklyAvailability: ["Monday", "Tuesday", "Wednesday"] };
    const monday = zonedCivilToUtc(2026, 12, 7, TZ);
    const tuesday = zonedCivilToUtc(2026, 12, 8, TZ);
    const without = buildTrainingStreak({ completedDates: [monday], prefs, now: AT, timeZone: TZ });
    const withMobility = buildTrainingStreak({
      completedDates: [monday, ...mobilityStreakInstants([{ status: "complete", performedAt: new Date(tuesday.getTime() + 9 * 3_600_000), durationSeconds: 480 }], TZ)],
      prefs,
      now: AT,
      timeZone: TZ,
    });
    expect(withMobility.current).toBeGreaterThan(without.current);
  });

  it("estimates time from the checked drills and fills defaults for a checked drill", () => {
    const cooldown = getMobilityRoutine("cooldown")!;
    expect(estimateSecondsForRows(cooldown, [{ exerciseKey: "couch" }, { exerciseKey: "couch" }])).toBe(150);
    expect(drillDefaults(cooldown, "pigeon")).toEqual({ holdSeconds: 60, reps: null, sets: 1 });
    expect(drillDefaults(cooldown, "nope")).toBeNull();
    expect(routineRowCount(cooldown)).toBe(7);
  });
});

describe("saving and counting mobility sessions", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.mocked(requireUserOrThrow).mockReset();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("counts drills, not drill-and-side rows: all 5 Cooldown drills is complete even though it logs 7 rows", async () => {
    const user = await makeUser("mobility-drills-complete@example.com");
    vi.mocked(requireUserOrThrow).mockResolvedValue({ id: user.id } as never);
    const rows: Array<[string, string]> = [
      ["couch", "left"], ["couch", "right"],
      ["pigeon", "left"], ["pigeon", "right"],
      ["butterfly", ""], ["child", ""], ["breath", ""],
    ];
    const fields: Record<string, string> = { rowCount: String(rows.length) };
    rows.forEach(([key, side], i) => {
      fields[`rows.${i}.exerciseKey`] = key;
      fields[`rows.${i}.side`] = side;
      fields[`rows.${i}.done`] = "on";
    });
    const out = await runAction(formFor("cooldown", fields));
    expect(out.redirect).toContain("done=5&of=5");
    const saved = await prisma.mobilitySession.findFirstOrThrow({ where: { userId: user.id } });
    expect(saved.status).toBe("complete");
    const recent = await listRecentMobilitySessions(user.id, 3);
    expect(recent[0]).toMatchObject({ status: "complete", drillCount: 5 });
  });

  it("a session stored as partial by the old row check shows complete on Progress, and 3 of 5 drills stays partial", async () => {
    const user = await makeUser("mobility-drills-legacy@example.com");
    const cooldown = getMobilityRoutine("cooldown")!;
    const set = (exerciseKey: string, side: string) => ({
      exerciseKey, side, holdSeconds: 60, reps: null, sets: 1,
      depthValue: null, depthUnit: "", heightMark: "", painFlag: false,
    });
    // Saved before the fix: 5 drills logged as 7 side rows, but stored "partial".
    await saveMobilitySession({
      userId: user.id,
      routineId: "cooldown",
      performedAt: new Date(AT.getTime() - 3_600_000),
      durationSeconds: 450,
      status: "partial",
      sets: [set("couch", "left"), set("couch", "right"), set("pigeon", "left"), set("pigeon", "right"), set("butterfly", ""), set("child", ""), set("breath", "")],
    });
    // The screenshot case: couch, pigeon, butterfly = 5 side rows = 3 drills.
    await saveMobilitySession({
      userId: user.id,
      routineId: "cooldown",
      performedAt: AT,
      durationSeconds: 360,
      status: "partial",
      sets: [set("couch", "left"), set("couch", "right"), set("pigeon", "left"), set("pigeon", "right"), set("butterfly", "")],
    });
    // Only the left Couch stretch: one side of a two-sided drill is not the whole drill.
    await saveMobilitySession({
      userId: user.id,
      routineId: "cooldown",
      performedAt: new Date(AT.getTime() + 3_600_000),
      durationSeconds: 75,
      status: "complete",
      sets: [set("couch", "left")],
    });
    const recent = await listRecentMobilitySessions(user.id, 5);
    expect(recent.map((row) => [row.status, row.drillCount])).toEqual([
      ["partial", 1],
      ["partial", 3],
      ["complete", 5],
    ]);
    expect(completedDrillKeys(cooldown, [{ exerciseKey: "couch", side: "left" }])).toEqual([]);
  });

  it("saves real time and status, and does not double-save a retried request", async () => {
    const user = await makeUser("mobility-real-time@example.com");
    const first = await saveMobilitySession({
      userId: user.id,
      routineId: "cooldown",
      durationSeconds: 421,
      status: "partial",
      sets: [],
    });
    expect(first.durationSeconds).toBe(421);
    expect(first.status).toBe("partial");
    const again = await saveMobilitySession({
      userId: user.id,
      routineId: "cooldown",
      durationSeconds: 421,
      status: "partial",
      sets: [],
    });
    expect(again.id).toBe(first.id);
    expect(await prisma.mobilitySession.count({ where: { userId: user.id } })).toBe(1);
  });

  it("keeps the old default: no time given means the routine's own timers", async () => {
    const user = await makeUser("mobility-default-time@example.com");
    const saved = await saveMobilitySession({ userId: user.id, routineId: "cooldown", sets: [] });
    expect(saved.durationSeconds).toBe(450);
    expect(saved.status).toBe("complete");
  });

  it("a checked-off drill saves with the prescribed hold, and checking everything makes the session complete", async () => {
    const user = await makeUser("mobility-check@example.com");
    vi.mocked(requireUserOrThrow).mockResolvedValue({ id: user.id } as never);
    const cooldown = getMobilityRoutine("cooldown")!;
    const fields: Record<string, string> = { rowCount: "2", minutes: "" };
    fields["rows.0.exerciseKey"] = "couch";
    fields["rows.0.side"] = "left";
    fields["rows.0.done"] = "on";
    fields["rows.1.exerciseKey"] = "pigeon";
    fields["rows.1.side"] = "left";
    // Not checked and nothing typed: not part of the session.
    const out = await runAction(formFor("cooldown", fields));
    expect(out.redirect).toContain("/mobility/cooldown?saved=1");
    expect(out.redirect).toContain(`done=1&of=${cooldown.blocks.length}`);
    const row = await prisma.mobilitySession.findFirstOrThrow({
      where: { userId: user.id },
      include: { sets: true },
    });
    expect(row.status).toBe("partial");
    expect(row.sets).toHaveLength(1);
    expect(row.sets[0]).toMatchObject({ exerciseKey: "couch", side: "left", holdSeconds: 75, sets: 1 });
    expect(row.durationSeconds).toBe(75);
  });

  it("uses minutes or timer seconds when given, rejects an empty save", async () => {
    const user = await makeUser("mobility-minutes@example.com");
    vi.mocked(requireUserOrThrow).mockResolvedValue({ id: user.id } as never);
    const empty = await saveMobilityLogAction({}, formFor("cooldown", { rowCount: "0" }));
    expect(empty.error).toMatch(/Check off at least one drill/);
    const typed = await runAction(formFor("cooldown", { rowCount: "0", minutes: "9" }));
    expect(typed.redirect).toContain("min=9");
    const timed = await runAction(
      formFor("cooldown", {
        rowCount: "1",
        elapsedSeconds: "503",
        "rows.0.exerciseKey": "couch",
        "rows.0.side": "left",
        "rows.0.done": "on",
      }),
    );
    expect(timed.redirect).toContain("min=8");
    const bad = await saveMobilityLogAction({}, formFor("cooldown", { rowCount: "0", minutes: "999" }));
    expect(bad.error).toMatch(/between 1 and 240/);
  });

  it("Progress, the weekly wrap, the streak and the staff queue all count a saved session, apart from lifting", async () => {
    const user = await makeUser("mobility-stats@example.com");
    const profileTz = TZ;
    await prisma.profile.upsert({
      where: { userId: user.id },
      update: { timeZone: profileTz },
      create: { userId: user.id, timeZone: profileTz },
    });
    await saveMobilitySession({ userId: user.id, routineId: "cooldown", performedAt: AT, durationSeconds: 540, sets: [] });
    await saveMobilitySession({ userId: user.id, routineId: "upper-back", performedAt: LAST_WEEK, durationSeconds: 400, status: "partial", sets: [] });

    const summary = await getMobilitySummary(user.id, NOW, TZ);
    expect(summary).toMatchObject({ weekSessions: 1, weekMinutes: 9, allSessions: 2, allMinutes: 16 });
    const recent = await listRecentMobilitySessions(user.id, 5);
    expect(recent.map((row) => row.routineId)).toEqual(["cooldown", "upper-back"]);

    const wrap = await getWeeklyWrapped(user.id, AT, TZ);
    expect(wrap.mobilitySessions).toBe(1);
    expect(wrap.mobilityMinutes).toBe(9);
    expect(wrap.workoutsLogged).toBe(0);
    expect(wrap.daysTrained).toBe(1);

    const companion = await getCompanionProgress(user.id, "lb", AT);
    expect(companion.mobility.allSessions).toBe(2);
    expect(companion.workoutCount).toBe(0);
    expect(companion.streak.weekDots.some((dot) => dot.completed)).toBe(true);

    const queue = await listMembersNeedingWeeklyComment(AT);
    expect(queue.members.map((row) => row.activityLabel).join(" ")).toMatch(/mobility/i);
  });

  it("staff member trends show mobility apart from workouts", async () => {
    const member = await makeUser("mobility-staff-member@example.com");
    const admin = await makeUser("mobility-staff-admin@example.com");
    await prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } });
    await saveMobilitySession({ userId: member.id, routineId: "cooldown", performedAt: AT, durationSeconds: 600, sets: [] });
    const trends = await listMemberTrendsForStaff({ staffUserId: admin.id, staffRole: "admin", now: AT });
    const row = trends.find((item) => item.userId === member.id)!;
    expect(row.mobilitySessionsThisWeek).toBe(1);
    expect(row.mobilityMinutesThisWeek).toBe(10);
    expect(row.mobilitySessionsAllTime).toBe(1);
    expect(row.workoutsCompleteThisWeek).toBe(0);
  });
});
