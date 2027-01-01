import type { Box } from "./types.js";

/**
 * Where the face goes when the caller doesn't say: in the middle, a little
 * above centre, as on most ID photos. Fractions of the crop, from 0 to 1.
 */
export const DEFAULT_FACE_AREA: Readonly<Box> = {
  x: 0.285,
  y: 0.21,
  width: 0.43,
  height: 0.41,
};

export type CropRectInput = {
  /** Size of the original photo, in pixels. */
  sourceWidth: number;
  sourceHeight: number;
  /** Size you want. Only its shape matters here. */
  width: number;
  height: number;
  /** The face in the original photo, in pixels. Leave out to crop the centre. */
  faceBox?: Box | null;
  /** The part of the crop that the face should fit in, as fractions 0 to 1. */
  faceArea?: Box;
};

/**
 * Works out which part of a photo to keep so that the face fits `faceArea`.
 * Near an edge, or when the face fills the photo, it gets as close as it can
 * without leaving the photo.
 */
export function getCropRect({
  sourceWidth: srcWidth,
  sourceHeight: srcHeight,
  width,
  height,
  faceBox,
  faceArea = DEFAULT_FACE_AREA,
}: CropRectInput): Box {
  const targetAspect = width / height;

  if (!faceBox) {
    let cropWidth = srcWidth;
    let cropHeight = cropWidth / targetAspect;
    if (cropHeight > srcHeight) {
      cropHeight = srcHeight;
      cropWidth = cropHeight * targetAspect;
    }
    return {
      x: Math.round((srcWidth - cropWidth) / 2),
      y: Math.round((srcHeight - cropHeight) / 2),
      width: Math.round(cropWidth),
      height: Math.round(cropHeight),
    };
  }

  // Photo pixels per wanted pixel. The larger one makes the whole face fit.
  const scale = Math.max(
    faceBox.width / (faceArea.width * width),
    faceBox.height / (faceArea.height * height),
  );
  let cropWidth = width * scale;
  let cropHeight = height * scale;

  if (cropWidth > srcWidth) {
    cropWidth = srcWidth;
    cropHeight = cropWidth / targetAspect;
  }
  if (cropHeight > srcHeight) {
    cropHeight = srcHeight;
    cropWidth = cropHeight * targetAspect;
  }

  let cropX =
    faceBox.x +
    faceBox.width / 2 -
    (faceArea.x + faceArea.width / 2) * cropWidth;
  let cropY =
    faceBox.y +
    faceBox.height / 2 -
    (faceArea.y + faceArea.height / 2) * cropHeight;

  // Stay inside the photo.
  cropX = Math.max(0, Math.min(cropX, srcWidth - cropWidth));
  cropY = Math.max(0, Math.min(cropY, srcHeight - cropHeight));

  return {
    x: Math.round(cropX),
    y: Math.round(cropY),
    width: Math.round(cropWidth),
    height: Math.round(cropHeight),
  };
}

type Landmark = { x: number; y: number; visibility?: number };

/** Turns face landmarks (0 to 1) into a pixel box, or null if they look wrong. */
export function faceBoxFromLandmarks(
  landmarks: readonly Landmark[] | undefined,
  width: number,
  height: number,
): Box | null {
  if (!landmarks) return null;
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  let count = 0;
  let visibilitySum = 0;
  for (const p of landmarks) {
    if (typeof p.x !== "number" || typeof p.y !== "number") continue;
    count++;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (typeof p.visibility === "number") visibilitySum += p.visibility;
  }
  // The model often leaves visibility at 0 for every point: treat that as seen.
  const visibility = visibilitySum > 0 ? visibilitySum / count : 1;
  if (count < 20 || visibility < 0.7) return null;

  const box = {
    x: Math.max(0, minX) * width,
    y: Math.max(0, minY) * height,
    width: Math.min(1, Math.max(0, maxX - minX)) * width,
    height: Math.min(1, Math.max(0, maxY - minY)) * height,
  };
  const area = (box.width * box.height) / (width * height);
  const aspect = box.width / (box.height || 1);
  const looksLikeAFace =
    area >= 0.01 && area <= 0.85 && aspect >= 0.45 && aspect <= 2.2;
  return looksLikeAFace ? box : null;
}

/** Where a face usually is in a portrait. Used when none was found. */
export function guessFaceBox(width: number, height: number): Box {
  const w = width * 0.38;
  return {
    x: (width - w) / 2,
    y: height * 0.22,
    width: w,
    height: height * 0.5,
  };
}
