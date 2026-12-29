import { say } from "./i18n/phrase.ts";
export interface ProcessedImageResult {
  filename: string;
  mimeType: "image/webp" | "image/jpeg";
  width: number;
  height: number;
  originalBytes: number;
  displayBytes: number;
  thumbBytes: number;
  displayDataBase64: string;
  thumbDataBase64: string;
}

function loadFileToImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(say("Could not decode image file locally.")));
    };
    img.src = url;
  });
}

function renderDerivative(
  img: HTMLImageElement,
  maxEdge: number,
  quality: number,
): { dataUrl: string; mimeType: "image/webp" | "image/jpeg"; width: number; height: number; bytes: number } {
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(say("Canvas 2D context unavailable."));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  let mimeType: "image/webp" | "image/jpeg" = "image/webp";
  let dataUrl = canvas.toDataURL("image/webp", quality);
  if (!dataUrl.startsWith("data:image/webp")) {
    mimeType = "image/jpeg";
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }

  const base64Part = dataUrl.split(",")[1] ?? "";
  const bytes = Math.ceil((base64Part.length * 3) / 4);
  return { dataUrl, mimeType, width, height, bytes };
}

export async function processImageLocally(file: File): Promise<ProcessedImageResult> {
  if (!file.type.startsWith("image/")) {
    throw new Error(say("Please select an image file (JPEG, PNG, or WebP)."));
  }
  const img = await loadFileToImage(file);
  const display = renderDerivative(img, 1600, 0.86);
  const thumb = renderDerivative(img, 400, 0.82);

  return {
    filename: file.name,
    mimeType: display.mimeType,
    width: display.width,
    height: display.height,
    originalBytes: file.size,
    displayBytes: display.bytes,
    thumbBytes: thumb.bytes,
    displayDataBase64: display.dataUrl,
    thumbDataBase64: thumb.dataUrl,
  };
}
