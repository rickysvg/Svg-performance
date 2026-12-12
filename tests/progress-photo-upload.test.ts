// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const upload = vi.fn();
vi.mock("@/app/actions/body-metrics", () => ({ uploadProgressPhotoAction: (...args: unknown[]) => upload(...args) }));

import { fitWithin, photoNeedsShrink, UPLOAD_SAFE_BYTES } from "@/lib/photo-upload-prep";
import { uploadPhoto } from "@/components/progress/PhotoUploadForm";

describe("photo upload prep", () => {
  it("keeps the request under Vercel's 4.5 MB body cap", () => {
    expect(UPLOAD_SAFE_BYTES).toBeLessThan(4.5 * 1024 * 1024);
  });
  it("shrinks big or unsupported photos only", () => {
    expect(photoNeedsShrink({ size: 1_000_000, type: "image/jpeg" })).toBe(false);
    expect(photoNeedsShrink({ size: 6_000_000, type: "image/jpeg" })).toBe(true);
    expect(photoNeedsShrink({ size: 500_000, type: "image/heic" })).toBe(true);
  });
  it("fits the long edge and keeps the shape", () => {
    expect(fitWithin(4032, 3024, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 });
  });
});

describe("uploadPhoto", () => {
  beforeEach(() => {
    upload.mockReset();
    upload.mockImplementation(async () => ({}));
  });

  it("passes a small photo straight to the server", async () => {
    upload.mockResolvedValue({ success: "ok" });
    const form = new FormData();
    form.set("file", new File([new Uint8Array(1000)], "a.jpg", { type: "image/jpeg" }));
    await expect(uploadPhoto({}, form)).resolves.toEqual({ success: "ok" });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("turns a refused upload (413) into a message instead of crashing the page", async () => {
    upload.mockImplementation(async () => {
      throw new Error("413 refused");
    });
    const form = new FormData();
    form.set("file", new File([new Uint8Array(1000)], "a.jpg", { type: "image/jpeg" }));
    const state = await uploadPhoto({}, form);
    expect(state.error).toMatch(/did not go through/);
  });

  it("does not send a photo it cannot read", async () => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(10)], "a.heic", { type: "image/heic" }));
    const state = await uploadPhoto({}, form);
    expect(state.error).toMatch(/could not read/);
    expect(upload).not.toHaveBeenCalled();
  });
});
