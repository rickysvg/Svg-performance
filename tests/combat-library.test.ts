import { describe, expect, it } from "vitest";
import {
  COMBAT_LIBRARY,
  UNTRIMMED_CLIP_IDS,
  libraryReviewQueue,
  memberSwappable,
  needsReview,
  needsTrim,
  withClipTrim,
} from "@/lib/combat-library";
import { filterExerciseLibrary } from "@/lib/exercise-library";
import { DEMO_FORM_VIDEOS, isYoutubeFormUrl } from "@/lib/form-videos";
import { v2StrengthDays } from "@/lib/v2-lifts";
import { planBikeDose, pickBikeSessionForPlan } from "@/lib/bike-sessions";
import { BIKE_SESSIONS } from "@/lib/bike-sessions";
import { shapeDayPlan } from "@/lib/fight-camp";
import type { DayPlan } from "@/lib/week-plan";

describe("combat swap library", () => {
  it("keeps 151 exercises live and holds the rest", () => {
    const queue = libraryReviewQueue();
    const trimmed = COMBAT_LIBRARY.filter((row) => row.videoEnd != null);
    expect(COMBAT_LIBRARY).toHaveLength(203);
    expect(queue.live + queue.held).toBe(203);
    if (trimmed.length === 0) {
      expect(queue.needsReview).toHaveLength(20);
      expect(queue.needsTrim).toHaveLength(46);
      expect(queue.live).toBe(151);
      expect(queue.held).toBe(52);
      expect(queue.queueCount).toBe(55);
      return;
    }
    expect(trimmed).toHaveLength(52);
    for (const row of trimmed) {
      expect(row.videoEnd! - row.videoStart).toBeLessThanOrEqual(60);
      expect(row.videoEnd).toBeGreaterThan(row.videoStart);
    }
    expect(queue.live).toBe(200);
    expect(queue.held).toBe(3);
    expect(queue.needsTrim).toHaveLength(0);
    expect(queue.needsReview.map((row) => row.id).sort()).toEqual([
      "fat-grip-dumbbell-hold",
      "front-neck-bridge",
      "lying-plate-neck-flexion",
    ]);
    expect(memberSwappable(COMBAT_LIBRARY.find((row) => row.id === "gi-pull-up")!)).toBe(true);
  });

  it("publishes the long-clip trims and keeps low-confidence clips in review", () => {
    const mediumIds = [
      "belt-squat",
      "pistol-squat",
      "glute-ham-raise",
      "meadows-row",
      "l-sit",
      "dragon-flag",
      "kettlebell-complex",
    ];
    const preview = COMBAT_LIBRARY.map((row) => {
      if ((UNTRIMMED_CLIP_IDS as readonly string[]).includes(row.id)) return row;
      if (row.durationSec <= 60) return row;
      return withClipTrim(row, { videoStart: 0, videoEnd: Math.min(30, row.durationSec) });
    });
    const long = preview.filter((row) => row.durationSec > 60);
    const trimmed = long.filter((row) => row.videoEnd != null);
    const high = trimmed.filter((row) => row.confidence === "high" && memberSwappable(row));
    const medium = trimmed.filter((row) => row.confidence === "medium" && memberSwappable(row));
    const gi = COMBAT_LIBRARY.find((row) => row.id === "gi-pull-up")!;
    expect(trimmed).toHaveLength(40);
    expect(high).toHaveLength(33);
    expect(medium.map((row) => row.id).sort()).toEqual([...mediumIds].sort());
    expect(gi.confidence).toBe("medium");
    expect(gi.videoStart).toBe(8);
    expect(gi.videoEnd).toBe(47);
    expect(memberSwappable(gi)).toBe(true);
    expect(needsReview(gi)).toBe(false);
    expect(needsTrim(gi)).toBe(false);
    expect(UNTRIMMED_CLIP_IDS).toHaveLength(0);
    const rope = COMBAT_LIBRARY.find((row) => row.id === "rope-climb")!;
    expect(rope.videoStart).toBe(0);
    expect(rope.videoEnd).toBe(60);
    expect(needsTrim(rope)).toBe(false);
    expect(memberSwappable(rope)).toBe(true);
    const live = preview.filter(memberSwappable).length;
    expect(live).toBe(200);
    expect(preview.length - live).toBe(3);
    const overlong = withClipTrim(rope, { videoStart: 0, videoEnd: 90 });
    expect(overlong.videoStart).toBe(rope.videoStart);
    expect(overlong.videoEnd).toBe(rope.videoEnd);
    const zercher = COMBAT_LIBRARY.find((row) => row.id === "zercher-squat")!;
    const rejected = withClipTrim(zercher, { videoStart: 0, videoEnd: 90 });
    expect(rejected.videoStart).toBe(zercher.videoStart);
    expect(rejected.videoEnd).toBe(zercher.videoEnd);
  });

  it("hides low-confidence clips and the four untrimmed long clips", () => {
    const hidden = COMBAT_LIBRARY.filter((row) => !memberSwappable(row)).map((row) => row.name);
    expect(hidden).not.toContain("Gi pull-up");
    expect(hidden).not.toContain("Band rotational punch");
    expect(hidden).toContain("Fat-grip dumbbell hold");
    expect(hidden).toContain("Front neck bridge");
    expect(hidden).toContain("Lying plate neck flexion");
    expect(hidden).not.toContain("Rope climb");
    expect(hidden).not.toContain("Banded neck flexion");
    expect(hidden).not.toContain("Sledgehammer tire strike");
    expect(hidden).not.toContain("Band-resisted penetration shot");
    expect(hidden).not.toContain("Zercher squat");
    expect(hidden).not.toContain("Pull-up");
    const meadows = COMBAT_LIBRARY.find((row) => row.name === "Meadows row")!;
    expect(memberSwappable(meadows)).toBe(true);
    expect(needsTrim(meadows)).toBe(false);
    expect(meadows.videoStart).toBe(20);
    expect(meadows.videoEnd).toBe(80);
    const dragon = COMBAT_LIBRARY.find((row) => row.name === "Dragon flag")!;
    expect(needsReview(dragon)).toBe(false);
    expect(memberSwappable(dragon)).toBe(true);
    const gi = COMBAT_LIBRARY.find((row) => row.id === "gi-pull-up")!;
    expect(gi.videoStart).toBe(8);
    expect(gi.videoEnd).toBe(47);
    expect(gi.videoUrl).toContain("aETZyO6XWuY");
    expect(gi.videoUrl).not.toContain("ctd_UWc0I1w");
    const punch = COMBAT_LIBRARY.find((row) => row.id === "band-rotational-punch")!;
    expect(punch.videoStart).toBe(2);
    expect(punch.videoEnd).toBe(13);
    expect(punch.videoUrl).toContain("LE804AV8pV0");
    expect(memberSwappable(punch)).toBe(true);
    const step = COMBAT_LIBRARY.find((row) => row.id === "penetration-step")!;
    expect(step.videoStart).toBe(14);
    expect(step.videoEnd).toBe(29);
    const granby = COMBAT_LIBRARY.find((row) => row.id === "granby-roll")!;
    expect(granby.videoStart).toBe(9);
    expect(granby.videoEnd).toBe(22);
    expect(needsReview(gi)).toBe(false);
    const lift = COMBAT_LIBRARY.find((row) => row.id === "half-kneeling-cable-lift")!;
    expect(lift.videoUrl).toContain("QPhnxyPhSqs");
    expect(lift.videoUrl).not.toContain("fYVKVAbbFTM");
    expect(lift.videoStart).toBe(0);
    expect(lift.videoEnd).toBe(20);

    const picker = filterExerciseLibrary({ category: "lower", equipment: "gym" }).map((row) => row.name);
    expect(picker).toContain("Zercher squat");
    expect(picker).toContain("Bulgarian split squat");
    expect(picker).not.toContain("Gi pull-up");
    expect(DEMO_FORM_VIDEOS["Zercher squat"]?.url).toContain("t=8");
    expect(DEMO_FORM_VIDEOS["Zercher squat"]?.url).toContain("end=50");
    expect(DEMO_FORM_VIDEOS["Pull-up"]?.url).toContain("t=40");
    expect(DEMO_FORM_VIDEOS["Pull-up"]?.url).toContain("end=100");
  });

  it("puts high and medium library lifts in the templates and leaves the unverified moves out", () => {
    const names = v2StrengthDays().flatMap((day) => day.exercises.create.map((row) => row.name));
    for (const name of [
      "Zercher squat",
      "Bulgarian split squat",
      "Nordic hamstring curl",
      "Pull-up",
      "Push press",
      "Sandbag front squat",
    ]) {
      expect(names, name).toContain(name);
      expect(isYoutubeFormUrl(DEMO_FORM_VIDEOS[name]?.url ?? ""), name).toBe(true);
    }
    for (const banned of ["med-ball slam", "sled", "banded neck", "mid-thigh"]) {
      expect(names.join(" | ").toLowerCase()).not.toContain(banned);
    }
  });

  it("moves the Wednesday bike from 10/50 toward 10/20 and keeps Sunday aerobic", () => {
    const alactic = BIKE_SESSIONS.find((row) => row.id === "daru-alactic")!;
    const week1 = planBikeDose(alactic, "intermediate", 0);
    const week2 = planBikeDose(alactic, "intermediate", 1);
    const week3 = planBikeDose(alactic, "beginner", 2);
    expect(week1.workSeconds).toBe(10);
    expect(week1.restSeconds).toBe(50);
    expect(week1.roundsPerSet).toBe(6);
    expect(week2.restSeconds).toBe(40);
    expect(week2.roundsPerSet).toBe(8);
    expect(week3.restSeconds).toBe(20);
    expect(week3.sets).toBe(1);
    expect(week3.roundsPerSet).toBe(4);
    expect(planBikeDose(alactic, "intermediate", 0, "taper").workSeconds).toBe(8);
    expect(planBikeDose(alactic, "intermediate", 0, "taper").restSeconds).toBe(60);

    const cardiac = BIKE_SESSIONS.find((row) => row.id === "jamieson-cardiac")!;
    expect(planBikeDose(cardiac, "intermediate", 0).workSeconds).toBe(30 * 60);
    expect(planBikeDose(cardiac, "beginner", 0).workSeconds).toBe(20 * 60);
    expect(planBikeDose(cardiac, "intermediate", 2).workSeconds).toBe(40 * 60);
    expect(pickBikeSessionForPlan("Wednesday", 0).programDayNumber).toBe(5);
    expect(pickBikeSessionForPlan("Sunday", 2, "peak").id).toBe("fight-pace");
  });

  it("swaps the Friday circuit for technical bag in camp and drops it in the taper", () => {
    const day: DayPlan = {
      weekday: "Friday",
      active: true,
      optionalDay: false,
      deload: false,
      testingWeek: false,
      summary: "Conditioning+Mobility",
      mesoBlock: "A",
      mesoLabel: "Block A",
      sessions: [
        { kind: "conditioning", label: "Conditioning", dayNumber: 10 },
        { kind: "mobility", label: "Mobility — easy hips" },
      ],
    };
    const base = shapeDayPlan(day, "base");
    expect(base.sessions[0]?.kind).toBe("skill");
    expect(base.sessions[0]?.label).not.toMatch(/circuit/i);
    const taper = shapeDayPlan(day, "taper");
    expect(taper.sessions.map((session) => session.label)).toEqual(["Mobility — easy hips"]);
    expect(taper.sessions.some((session) => /circuit/i.test(session.label))).toBe(false);
  });
});
