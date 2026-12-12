import { isNativeApp } from "@/lib/native-app";
import {
  SHARE_CARD_APP_LINK,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  type ShareCardStyle,
  type ShareStat,
} from "@/lib/share-card";

const PHOTO_SRC = "/tiles/train.webp";
const LOGO_SRC = "/svg-performance-badge.webp";

export type ShareCardSummary = {
  goal: string;
  targets: string[];
  payoff: string;
  whenLabel?: string;
};

export type ShareCardDrawInput = {
  style: ShareCardStyle;
  title: string;
  stats: ShareStat[];
  summary?: ShareCardSummary | null;
};

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fill();
}

async function loadImage(src: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  // A stuck image must not leave the Share button on "Preparing…" forever.
  await Promise.race([
    image.decode(),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Image timed out.")), 6000)),
  ]);
  return image;
}

function antonFamily() {
  const raw =
    typeof document === "undefined"
      ? ""
      : getComputedStyle(document.documentElement).getPropertyValue("--font-anton").trim();
  return raw || "Anton, sans-serif";
}

async function ensureAnton() {
  try {
    const family = antonFamily();
    await Promise.race([
      Promise.all([document.fonts.load(`400 80px ${family}`), document.fonts.ready]),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  } catch {
    /* fallback to system */
  }
}

export async function renderShareCardBlob(input: ShareCardDrawInput): Promise<Blob> {
  await ensureAnton();
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_CARD_WIDTH;
  canvas.height = SHARE_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available.");

  const lime = "#CBF805";
  const black = "#0a0a0a";
  const white = "#ffffff";
  const isLime = input.style === "lime";
  const isPhoto = input.style === "photo";
  const bg = isLime ? lime : black;
  const ink = isLime ? black : white;
  const accent = isLime ? black : lime;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (isPhoto) {
    try {
      const photo = await loadImage(PHOTO_SRC);
      const scale = Math.max(canvas.width / photo.width, canvas.height / photo.height);
      const w = photo.width * scale;
      const h = photo.height * scale;
      ctx.drawImage(photo, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    } catch {
      ctx.fillStyle = black;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(canvas.width / 2, 270, 118, 0, Math.PI * 2);
  ctx.stroke();
  try {
    const logo = await loadImage(LOGO_SRC);
    const size = 220;
    ctx.drawImage(logo, (canvas.width - size) / 2, 160, size, size);
  } catch {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(canvas.width / 2, 270, 80, 0, Math.PI * 2);
    ctx.fill();
  }

  const display = antonFamily();
  ctx.textAlign = "center";
  ctx.fillStyle = accent;
  ctx.font = `400 36px ${display}`;
  ctx.letterSpacing = "0.14em";
  ctx.fillText("WORKOUT COMPLETE", canvas.width / 2, 460);

  ctx.fillStyle = ink;
  ctx.font = `400 72px ${display}`;
  ctx.letterSpacing = "0.04em";
  const title = input.title.toUpperCase();
  wrapText(ctx, title, canvas.width / 2, 560, canvas.width - 140, 78);

  const stats = input.stats.slice(0, 4);
  const cellW = 380;
  const cellH = 200;
  const gap = 36;
  const gridW = cellW * 2 + gap;
  const startX = (canvas.width - gridW) / 2;
  const startY = 860;
  stats.forEach((stat, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = startX + col * (cellW + gap);
    const y = startY + row * (cellH + gap);
    ctx.fillStyle = isLime ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)";
    fillRoundRect(ctx, x, y, cellW, cellH, 28);
    ctx.fillStyle = isLime ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.7)";
    ctx.font = `400 28px ${display}`;
    ctx.fillText(stat.label.toUpperCase(), x + cellW / 2, y + 70);
    ctx.fillStyle = ink;
    drawStatValue(ctx, stat.value, stat.unit, x + cellW / 2, y + 145, display);
  });

  if (input.summary) {
    const rows = stats.length === 0 ? 0 : Math.ceil(stats.length / 2);
    const summaryY = rows === 0 ? 820 : startY + rows * (cellH + gap) + 20;
    drawShareSummary(ctx, input.summary, {
      y: summaryY,
      maxY: 1620,
      width: canvas.width,
      accent,
      ink,
      muted: isLime ? "rgba(0,0,0,0.72)" : "rgba(255,255,255,0.78)",
      display,
    });
  }

  ctx.textAlign = "center";
  ctx.fillStyle = ink;
  ctx.font = `400 34px ${display}`;
  ctx.fillText("SVG PERFORMANCE", canvas.width / 2, 1680);
  ctx.fillStyle = isLime ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.7)";
  ctx.font = "400 28px Geist, Arial, sans-serif";
  ctx.letterSpacing = "0";
  ctx.fillText(SHARE_CARD_APP_LINK, canvas.width / 2, 1740);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => {
      if (value) resolve(value);
      else reject(new Error("Could not build the share image."));
    }, "image/png");
  });
  return blob;
}

function drawShareSummary(
  ctx: CanvasRenderingContext2D,
  summary: ShareCardSummary,
  box: {
    y: number;
    maxY: number;
    width: number;
    accent: string;
    ink: string;
    muted: string;
    display: string;
  },
) {
  const maxWidth = box.width - 160;
  const center = box.width / 2;
  let y = box.y;
  ctx.textAlign = "center";
  ctx.letterSpacing = "0.14em";
  ctx.fillStyle = box.accent;
  ctx.font = `400 26px ${box.display}`;
  if (y <= box.maxY) ctx.fillText((summary.whenLabel ?? "TODAY").toUpperCase(), center, y);
  y += 42;
  ctx.letterSpacing = "0";
  ctx.fillStyle = box.ink;
  ctx.font = "400 32px Geist, Arial, sans-serif";
  y = drawWrapped(ctx, summary.goal, center, y, maxWidth, 40, box.maxY);
  y += 18;
  ctx.letterSpacing = "0.12em";
  ctx.fillStyle = box.muted;
  ctx.font = `400 24px ${box.display}`;
  if (y <= box.maxY) ctx.fillText("TARGETED", center, y);
  y += 40;
  ctx.letterSpacing = "0";
  ctx.fillStyle = box.accent;
  ctx.font = "400 30px Geist, Arial, sans-serif";
  y = drawWrapped(ctx, summary.targets.join("  ·  "), center, y, maxWidth, 38, box.maxY);
  y += 16;
  ctx.fillStyle = box.muted;
  ctx.font = "400 28px Geist, Arial, sans-serif";
  drawWrapped(ctx, summary.payoff, center, y, maxWidth, 36, box.maxY);
  ctx.letterSpacing = "0.04em";
  ctx.textAlign = "center";
}

function drawStatValue(
  ctx: CanvasRenderingContext2D,
  value: string,
  unit: string | undefined,
  centerX: number,
  y: number,
  display: string,
) {
  ctx.letterSpacing = "0.02em";
  ctx.font = `400 56px ${display}`;
  if (!unit) {
    ctx.textAlign = "center";
    ctx.fillText(value.toUpperCase(), centerX, y);
    return;
  }
  const numberWidth = ctx.measureText(value).width;
  ctx.font = `400 26px ${display}`;
  ctx.letterSpacing = "0.06em";
  const unitWidth = ctx.measureText(unit).width;
  const gap = 10;
  const start = centerX - (numberWidth + gap + unitWidth) / 2;
  ctx.textAlign = "left";
  ctx.font = `400 56px ${display}`;
  ctx.letterSpacing = "0.02em";
  ctx.fillText(value, start, y);
  ctx.font = `400 26px ${display}`;
  ctx.letterSpacing = "0.06em";
  ctx.fillText(unit, start + numberWidth + gap, y);
  ctx.textAlign = "center";
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  drawWrapped(ctx, text, x, y, maxWidth, lineHeight, Number.POSITIVE_INFINITY);
}

function drawWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxY: number,
) {
  const words = text.split(/\s+/).filter(Boolean);
  let line = "";
  let cursor = y;
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      if (cursor > maxY) return cursor;
      ctx.fillText(line, x, cursor);
      line = word;
      cursor += lineHeight;
    } else {
      line = next;
    }
  }
  if (line && cursor <= maxY) {
    ctx.fillText(line, x, cursor);
    cursor += lineHeight;
  }
  return cursor;
}

export async function downloadShareCard(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Give the browser a moment to start the save before the link goes away.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function readAsDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the image."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Last-resort save path that works inside the iPhone and Android app, where the share
 * sheet and file downloads can both be refused. Shows the picture full screen so the
 * member can press and hold it, then tap Save Image or Share.
 */
export async function showSharePreview(blob: Blob) {
  const src = await readAsDataUrl(blob);
  document.querySelector("[data-share-preview]")?.remove();
  const wrap = document.createElement("div");
  wrap.setAttribute("data-share-preview", "1");
  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-modal", "true");
  wrap.setAttribute("aria-label", "Your share image");
  wrap.style.cssText =
    "position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;background:rgba(0,0,0,0.94);" +
    "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;" +
    "padding:calc(env(safe-area-inset-top,0px) + 16px) 20px calc(env(safe-area-inset-bottom,0px) + 16px);" +
    "color:#fff;text-align:center;font-family:system-ui,sans-serif;";
  const img = document.createElement("img");
  img.src = src;
  img.alt = "SVG Performance share card";
  img.style.cssText = "max-width:100%;max-height:64vh;border-radius:16px;object-fit:contain;";
  const note = document.createElement("p");
  note.textContent = "Press and hold the picture, then tap Save Image or Share.";
  note.style.cssText = "margin:0;font-size:15px;line-height:1.4;max-width:20rem;";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Done";
  close.style.cssText =
    "min-height:48px;min-width:160px;border-radius:999px;border:0;background:#cbf805;color:#000;font-size:16px;font-weight:600;";
  close.addEventListener("click", () => wrap.remove());
  wrap.append(img, note, close);
  document.body.append(wrap);
}

export type ShareCardResult = "shared" | "downloaded" | "preview" | "cancelled";

function isCancel(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * Open the share sheet with the picture. Never throws for a refused share:
 * iPhone web views refuse a share that starts after a wait (NotAllowedError), so the
 * member gets a save screen instead of a failure. Call this straight from the tap
 * with a picture that is already built so the share still counts as a tap.
 */
export async function shareOrDownloadCard(blob: Blob, filename: string): Promise<ShareCardResult> {
  const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
    share?: (data: ShareData) => Promise<void>;
  });
  try {
    const file = new File([blob], filename, { type: "image/png" });
    if (nav?.share && nav.canShare?.({ files: [file] })) {
      await nav.share({
        files: [file],
        title: "SVG Performance",
        text: SHARE_CARD_APP_LINK,
      });
      return "shared";
    }
  } catch (error) {
    if (isCancel(error)) return "cancelled";
    // Refused or unsupported: fall through to the save paths below.
  }
  if (!isNativeApp()) {
    try {
      await downloadShareCard(blob, filename);
      return "downloaded";
    } catch {
      /* fall through to the preview */
    }
  }
  await showSharePreview(blob);
  return "preview";
}
