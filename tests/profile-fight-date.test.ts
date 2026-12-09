import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import {
  dateOnlyToUtcNoon,
  formatDateOnly,
  mondayKeyFromDateOnly,
  parseDateOnly,
} from "@/lib/date-only";
import { getProfileForUser, updateProfileForUser } from "@/lib/profile";
import {
  cancelFightCampForUser,
  getActiveCampSnapshot,
  getFightCampRow,
  saveFightCampForUser,
} from "@/lib/fight-camp";
import { startTrialForUser } from "@/lib/trial";
import { makeUser, resetDatabase } from "./helpers";

const ZONE = "America/Denver";
const FIGHT = "2027-01-23";

function zonedDay(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

const profileFields = {
  displayName: "Fighter",
  experienceLevel: "intermediate",
  equipment: ["Dumbbells"],
  weeklyAvailability: ["Monday", "Wednesday"],
  hoursPerWeek: 5,
  preferredUnits: "lb",
  claimsGymMembership: false,
  foodPreferences: "",
  allergies: "",
};

describe("date-only values", () => {
  it("keeps YYYY-MM-DD digits with no zone shift", () => {
    expect(parseDateOnly("2027-01-23")).toBe("2027-01-23");
    expect(parseDateOnly(" 2027-02-31 ")).toBeNull();
    expect(parseDateOnly("01/23/2027")).toBeNull();

    const utcMidnight = new Date("2027-01-23T00:00:00.000Z");
    expect(zonedDay(utcMidnight, "America/Denver")).toBe("2027-01-22");

    const stored = dateOnlyToUtcNoon(FIGHT);
    expect(stored).toBeTruthy();
    expect(formatDateOnly(stored)).toBe(FIGHT);
    expect(formatDateOnly(dateOnlyToUtcNoon(formatDateOnly(stored)))).toBe(FIGHT);
    expect(zonedDay(stored!, "America/Denver")).toBe(FIGHT);
    expect(zonedDay(stored!, "UTC")).toBe(FIGHT);
    // Auckland is UTC+13, so noon UTC is the next local morning. The saved day is still the key.
    expect(zonedDay(stored!, "Pacific/Auckland")).toBe("2027-01-24");
    expect(formatDateOnly(stored)).toBe(FIGHT);
  });

  it("picks the Monday of a date-only week without UTC midnight", () => {
    expect(mondayKeyFromDateOnly("2027-01-25")).toBe("2027-01-25");
    expect(mondayKeyFromDateOnly("2027-01-23")).toBe("2027-01-18");
    expect(mondayKeyFromDateOnly("2027-01-31")).toBe("2027-01-25");
    expect(mondayKeyFromDateOnly("not-a-date")).toBeNull();
  });

  it("renders profile and photo dates from the UTC day, not the browser day", () => {
    const profile = readFileSync("src/components/profile/ProfileForm.tsx", "utf8");
    const deeper = readFileSync("src/components/onboarding/DeepOnboardingForm.tsx", "utf8");
    const photo = readFileSync("src/components/progress/PhotoEditForm.tsx", "utf8");
    for (const source of [profile, deeper, photo]) {
      expect(source).toContain("formatDateOnly");
      expect(source).not.toContain(".getDate()");
    }
    expect(readFileSync("src/app/actions/profile.ts", "utf8")).not.toContain(
      "new Date(Number(fightMatch",
    );
    const focus = readFileSync("src/lib/focus-videos.ts", "utf8");
    expect(focus).toContain("mondayKeyFromDateOnly(input.weekStart)");
    expect(focus.indexOf("mondayKeyFromDateOnly")).toBeLessThan(focus.indexOf("new Date(input.weekStart)"));
  });
});

describe("profile fight date and camp", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("saves the date without competition status and does not drift on repeat saves", async () => {
    const user = await makeUser("fight-date@example.com");
    await startTrialForUser(user.id);
    let saved = await updateProfileForUser(user.id, {
      ...profileFields,
      competitionStatus: "",
      nextFightDate: FIGHT,
    });
    expect(formatDateOnly(saved.nextFightDate)).toBe(FIGHT);

    for (let i = 0; i < 2; i += 1) {
      const again = formatDateOnly(saved.nextFightDate);
      saved = await updateProfileForUser(user.id, {
        ...profileFields,
        competitionStatus: "",
        nextFightDate: again,
      });
      expect(formatDateOnly(saved.nextFightDate)).toBe(FIGHT);
    }

    const camp = await getActiveCampSnapshot(user.id, new Date(), ZONE);
    expect(camp?.fightDateKey).toBe(FIGHT);
    expect(camp?.weightClass).toBe("");

    await expect(
      updateProfileForUser(user.id, {
        ...profileFields,
        competitionStatus: "",
        nextFightDate: "2027-02-31",
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(formatDateOnly((await getProfileForUser(user.id))?.nextFightDate)).toBe(FIGHT);
    expect((await getFightCampRow(user.id))?.fightDateKey).toBe(FIGHT);
  });

  it("keeps a saved weight class and ends the camp when the profile date is cleared", async () => {
    const user = await makeUser("fight-sync@example.com");
    await startTrialForUser(user.id);
    const now = new Date();
    await saveFightCampForUser(
      user.id,
      { fightDate: "2027-03-01", weightClass: "170 lb class", discipline: "mma" },
      now,
      ZONE,
    );
    expect(formatDateOnly((await getProfileForUser(user.id))?.nextFightDate)).toBe("2027-03-01");

    await updateProfileForUser(user.id, {
      ...profileFields,
      competitionStatus: "none",
      nextFightDate: "2027-03-08",
    });
    const row = await getFightCampRow(user.id);
    expect(row?.status).toBe("active");
    expect(row?.fightDateKey).toBe("2027-03-08");
    expect(row?.weightClass).toBe("170 lb class");
    expect(formatDateOnly((await getProfileForUser(user.id))?.nextFightDate)).toBe("2027-03-08");

    await updateProfileForUser(user.id, {
      ...profileFields,
      competitionStatus: "amateur",
      nextFightDate: null,
    });
    expect((await getProfileForUser(user.id))?.nextFightDate).toBeNull();
    expect(await getActiveCampSnapshot(user.id, now, ZONE)).toBeNull();
    expect((await getFightCampRow(user.id))?.status).toBe("cancelled");
  });

  it("writes the profile date from the training camp and clears it when the camp ends", async () => {
    const user = await makeUser("fight-training@example.com");
    await startTrialForUser(user.id);
    const now = new Date();
    await saveFightCampForUser(
      user.id,
      { fightDate: FIGHT, weightClass: "Lightweight", discipline: "" },
      now,
      ZONE,
    );
    expect(formatDateOnly((await getProfileForUser(user.id))?.nextFightDate)).toBe(FIGHT);

    await cancelFightCampForUser(user.id, now);
    expect((await getProfileForUser(user.id))?.nextFightDate).toBeNull();
    expect(await getActiveCampSnapshot(user.id, now, ZONE)).toBeNull();
  });

  it("stores a fight date for a free member without opening a camp", async () => {
    const user = await makeUser("fight-free@example.com");
    const saved = await updateProfileForUser(user.id, {
      ...profileFields,
      competitionStatus: "",
      nextFightDate: FIGHT,
    });
    expect(formatDateOnly(saved.nextFightDate)).toBe(FIGHT);
    expect(await getFightCampRow(user.id)).toBeNull();
  });
});
