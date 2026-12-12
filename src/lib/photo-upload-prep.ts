/**
 * Vercel refuses any request body over 4.5 MB before our code runs (413
 * FUNCTION_PAYLOAD_TOO_LARGE). A full-size iPhone photo is often bigger, and the
 * refused upload used to take down the whole page. Shrink on the phone first.
 */
export const UPLOAD_SAFE_BYTES = Math.floor(3.5 * 1024 * 1024);
export const PHOTO_MAX_EDGE = 2048;
const ALLOWED = /^image\/(jpeg|png|webp)$/;

export function fitWithin(width: number, height: number, maxEdge: number) {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function photoNeedsShrink(file: { size: number; type: string }) {
  return file.size > UPLOAD_SAFE_BYTES || !ALLOWED.test(file.type);
}

type Drawable = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decode(file: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      /* fall back to an <img> */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

function encode(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare the photo."))), "image/jpeg", quality);
  });
}

/** Returns the file unchanged when it is already small and allowed, otherwise a smaller jpeg. */
export async function shrinkPhotoForUpload(file: File): Promise<File> {
  if (!photoNeedsShrink(file)) return file;
  const image = await decode(file);
  try {
    let blob: Blob | null = null;
    for (const [edge, quality] of [[PHOTO_MAX_EDGE, 0.85], [PHOTO_MAX_EDGE, 0.7], [1600, 0.7], [1280, 0.6]] as const) {
      const size = fitWithin(image.width, image.height, edge);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not prepare the photo.");
      ctx.drawImage(image.source, 0, 0, size.width, size.height);
      blob = await encode(canvas, quality);
      if (blob.size <= UPLOAD_SAFE_BYTES) break;
    }
    if (!blob) throw new Error("Could not prepare the photo.");
    const name = (file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } finally {
    image.close();
  }
}
