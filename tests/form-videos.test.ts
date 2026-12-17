import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { exerciseThumbSrc } from "@/lib/exercise-media";
import { findSkillProgram, getDemoProgram } from "@/lib/programs";
import {
  DEMO_FORM_VIDEOS,
  FORM_VIDEO_SHORT_MAX_SECONDS,
  formClipWindow,
  isYoutubeFormUrl,
  isYoutubeWatchUrl,
  lookupFormVideo,
  showFormVideoPending,
  skipsFormVideo,
  youtubeStartSeconds,
  youtubeThumbSrcs,
  youtubeVideoId,
} from "@/lib/form-videos";

describe("DEMO form videos", () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("gives every seeded DEMO exercise a gym-floor YouTube URL or an explicit pending flag", async () => {
    const program = await getDemoProgram();
    const skill = await findSkillProgram();
    const exercises = [
      ...program.days.flatMap((day) => day.exercises),
      ...(skill?.days ?? []).flatMap((day) => day.exercises),
    ];
    expect(skill?.days.length).toBeGreaterThanOrEqual(6);
    expect(exercises.length).toBeGreaterThanOrEqual(40);

    for (const exercise of exercises) {
      const catalog = DEMO_FORM_VIDEOS[exercise.name];
      expect(catalog, `missing catalog row for ${exercise.name}`).toBeTruthy();
      const hasUrl = Boolean(exercise.formVideoUrl);
      const pending = exercise.formVideoPending;
      if (catalog.omit || skipsFormVideo(exercise.name)) {
        expect(exercise.formVideoUrl, exercise.name).toBe("");
        expect(exercise.formVideoPending, exercise.name).toBe(false);
        const looked = lookupFormVideo(exercise.name, [
          {
            name: exercise.name,
            formVideoUrl: exercise.formVideoUrl,
            formVideoPending: exercise.formVideoPending,
          },
        ]);
        expect(looked.omit, exercise.name).toBe(true);
        expect(looked.url, exercise.name).toBe("");
        expect(showFormVideoPending(looked), exercise.name).toBe(false);
        continue;
      }
      expect(hasUrl || pending).toBe(true);
      if (pending) {
        expect(exercise.formVideoUrl).toBe("");
      } else {
        expect(isYoutubeFormUrl(exercise.formVideoUrl), exercise.name).toBe(true);
        expect(exercise.formVideoUrl).toBe(catalog.url);
      }
    }
  });

  it("keeps every catalog form link short, a Short, or timestamped", () => {
    for (const [name, entry] of Object.entries(DEMO_FORM_VIDEOS)) {
      if (entry.omit) {
        expect(entry.pending, name).toBe(false);
        expect(entry.url, name).toBe("");
        continue;
      }
      if (entry.pending) {
        expect(entry.url, name).toBe("");
        continue;
      }
      expect(isYoutubeFormUrl(entry.url), name).toBe(true);
      const shorts = /\/shorts\//.test(entry.url);
      const timed = youtubeStartSeconds(entry.url) !== null;
      const shortClip =
        typeof entry.seconds === "number" && entry.seconds <= FORM_VIDEO_SHORT_MAX_SECONDS;
      expect(shorts || timed || shortClip, name).toBe(true);
      if (!shorts && !timed) {
        expect(entry.seconds, name).toBeLessThanOrEqual(FORM_VIDEO_SHORT_MAX_SECONDS);
        expect(entry.seconds, name).toBeGreaterThan(0);
      }
    }
  });

  it("plays the audited windows and leaves the intentional gaps empty", () => {
    const replaced = lookupFormVideo("Close-grip push-up", [
      {
        name: "Close-grip push-up",
        formVideoUrl: "https://www.youtube.com/watch?v=WDIpL0pjun0",
        formVideoPending: false,
      },
    ]);
    expect(replaced.url).toContain("2cdIRe5tcqI");
    expect(replaced.url).toContain("t=2");
    expect(replaced.url).toContain("end=7");
    expect(DEMO_FORM_VIDEOS["Push-up"]?.url).toContain("WDIpL0pjun0");
    expect(DEMO_FORM_VIDEOS["Pause push-up"]?.url).toContain("WDIpL0pjun0");
    expect(DEMO_FORM_VIDEOS["Chin-up, band-assist, or lat pulldown"]?.url).toContain("9yVGh3XbJ34");

    const chin = lookupFormVideo("Chin-up", [
      {
        name: "Chin-up",
        formVideoUrl: "https://www.youtube.com/watch?v=9yVGh3XbJ34",
        formVideoPending: false,
      },
    ]);
    expect(chin.url).toContain("9oLqZ3CQfLI");
    expect(chin.url).toContain("end=17");

    expect(DEMO_FORM_VIDEOS["90/90 hip switches"]?.url).toContain("m51AZSXMvEA");
    expect(DEMO_FORM_VIDEOS["Hip openers"]?.url).toContain("MISZbbiqZiE");
    expect(formClipWindow(DEMO_FORM_VIDEOS["Hip openers"]?.url ?? "")).toEqual({ start: 0, end: 10 });
    expect(DEMO_FORM_VIDEOS["Tempo box step-up"]?.url).toContain("eltcRhv6uGQ");
    expect(formClipWindow(DEMO_FORM_VIDEOS["Tempo box step-up"]?.url ?? "")).toEqual({ start: 0, end: 15 });
    expect(formClipWindow(DEMO_FORM_VIDEOS["Superman"]?.url ?? "")).toEqual({ start: 0, end: 17 });
    expect(formClipWindow(DEMO_FORM_VIDEOS["Superman hold"]?.url ?? "")).toEqual({ start: 0, end: 8 });
    expect(formClipWindow(DEMO_FORM_VIDEOS["Jump split lunge"]?.url ?? "")).toEqual({ start: 7, end: 18 });
    expect(formClipWindow(DEMO_FORM_VIDEOS["Prone W raise"]?.url ?? "")).toEqual({ start: 0, end: 35 });

    expect(formClipWindow(DEMO_FORM_VIDEOS["Tempo walking lunge"]?.url ?? "")).toEqual({ start: 1, end: 13 });
    expect(DEMO_FORM_VIDEOS["Walking lunge"]?.url).toContain("mAgbXQdd4LM");
    expect(formClipWindow(DEMO_FORM_VIDEOS["Walking lunge"]?.url ?? "")).toEqual({ start: 0, end: 15 });

    for (const name of ["Tempo hip hinge", "Woodchop to sprawl"]) {
      expect(DEMO_FORM_VIDEOS[name]?.omit, name).toBe(true);
      expect(lookupFormVideo(name).omit, name).toBe(true);
      expect(lookupFormVideo(name).url, name).toBe("");
    }
    expect(lookupFormVideo("Shadowbox warm-up").omit).toBe(true);
  });

  it("trims the two long mobility clips to a 90 second window", () => {
    for (const name of ["Chair-supported slow roundhouse", "Head-to-toe joint circles"]) {
      const entry = DEMO_FORM_VIDEOS[name];
      expect(entry?.seconds, name).toBe(90);
      expect(formClipWindow(entry?.url ?? ""), name).toEqual({ start: 0, end: 90 });
    }
  });

  it("accepts Shorts and timestamped long-form, and rejects a long untimed watch URL", () => {
    expect(isYoutubeFormUrl("https://www.youtube.com/watch?v=nfX7IFK9UNI")).toBe(true);
    expect(isYoutubeFormUrl("https://www.youtube.com/shorts/1cVT3ee9mgU")).toBe(true);
    expect(isYoutubeFormUrl("https://www.youtube.com/watch?v=_oyxCn2iSjU")).toBe(false);
    expect(isYoutubeFormUrl("https://www.youtube.com/watch?v=_oyxCn2iSjU&t=45")).toBe(true);
    expect(isYoutubeFormUrl("https://youtu.be/_oyxCn2iSjU?t=1m30s")).toBe(true);
    expect(youtubeStartSeconds("https://youtu.be/_oyxCn2iSjU?t=1m30s")).toBe(90);
    expect(isYoutubeFormUrl("https://example.com/watch?v=nfX7IFK9UNI")).toBe(false);
    expect(isYoutubeFormUrl("https://example.com/shorts/1cVT3ee9mgU")).toBe(false);

    expect(isYoutubeWatchUrl("https://www.youtube.com/watch?v=_oyxCn2iSjU")).toBe(true);
    expect(isYoutubeWatchUrl("https://www.youtube.com/shorts/1cVT3ee9mgU")).toBe(false);
  });

  it("builds YouTube still URLs from a watch, youtu.be, or Shorts link", () => {
    expect(youtubeVideoId("https://www.youtube.com/watch?v=nfX7IFK9UNI")).toBe("nfX7IFK9UNI");
    expect(youtubeVideoId("https://youtu.be/nfX7IFK9UNI")).toBe("nfX7IFK9UNI");
    expect(youtubeVideoId("https://www.youtube.com/shorts/1cVT3ee9mgU")).toBe("1cVT3ee9mgU");
    expect(youtubeThumbSrcs("https://www.youtube.com/watch?v=nfX7IFK9UNI")[0]).toBe(
      "https://i.ytimg.com/vi/nfX7IFK9UNI/hqdefault.jpg",
    );
    expect(youtubeThumbSrcs("https://www.youtube.com/shorts/1cVT3ee9mgU")[0]).toBe(
      "https://i.ytimg.com/vi/1cVT3ee9mgU/hqdefault.jpg",
    );
  });

  it("falls back to the catalog when a stored day row is pending or a long untimed watch URL", () => {
    const goblet = lookupFormVideo("Goblet squat", [
      { name: "Goblet squat", formVideoUrl: "", formVideoPending: true },
    ]);
    expect(goblet.pending).toBe(false);
    expect(isYoutubeFormUrl(goblet.url)).toBe(true);
    expect(goblet.url).toMatch(/nfX7IFK9UNI/);

    const stale = lookupFormVideo("Goblet squat", [
      {
        name: "Goblet squat",
        formVideoUrl: "https://www.youtube.com/watch?v=_oyxCn2iSjU",
        formVideoPending: false,
      },
    ]);
    expect(stale.url).toMatch(/nfX7IFK9UNI/);
    expect(stale.pending).toBe(false);

    const neck = lookupFormVideo("Neck isometric matrix");
    expect(neck.pending).toBe(false);
    expect(neck.omit).toBe(false);
    expect(neck.url).toMatch(/LPIKF7Rrzc0/);
    expect(isYoutubeFormUrl(neck.url)).toBe(true);
    expect(showFormVideoPending(neck)).toBe(false);

    const staleShadow = lookupFormVideo("Shadowbox round 1 — empty hands", [
      {
        name: "Shadowbox round 1 — empty hands",
        formVideoUrl: "https://www.youtube.com/watch?v=1wCQLFhipbE",
        formVideoPending: false,
      },
    ]);
    expect(staleShadow.omit).toBe(true);
    expect(staleShadow.url).toBe("");
    expect(staleShadow.pending).toBe(false);
    expect(showFormVideoPending(staleShadow)).toBe(false);
    expect(lookupFormVideo("Shadowbox round 2 — hand weights").omit).toBe(true);
    expect(lookupFormVideo("Easy shadow cool-down").omit).toBe(true);
    expect(skipsFormVideo("Pivot-and-open shadow kicks")).toBe(false);
    expect(skipsFormVideo("Jab–cross (1–2)")).toBe(false);

    for (const name of [
      "Shadowbox round 1 — empty hands",
      "Shadowbox round 2 — hand weights",
      "Easy shadow cool-down",
      "Shadowbox warm-up",
    ]) {
      const relative = exerciseThumbSrc(name).replace(/^\//, "");
      expect(fs.existsSync(path.join(process.cwd(), "public", relative)), name).toBe(true);
    }
  });
});
