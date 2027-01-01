import { buildAlpha } from "./alpha.js";
import { faceBoxFromLandmarks, getCropRect, guessFaceBox } from "./geometry.js";
import type { TaskMessage, WorkerReply } from "./types.js";

export type FaceDetector = {
  detect(image: ImageBitmap): {
    faceLandmarks?: { x: number; y: number; visibility?: number }[][];
  };
};

type Mask = {
  width: number;
  height: number;
  getAsFloat32Array(): Float32Array;
};
export type PersonSegmenter = {
  segment(image: OffscreenCanvas): { confidenceMasks?: Mask[]; close(): void };
};

/** Crops one photo. Runs inside the worker. */
export async function processTask(
  task: TaskMessage,
  detector: FaceDetector,
  getSegmenter: () => Promise<PersonSegmenter>,
): Promise<Extract<WorkerReply, { type: "result" | "error" }>> {
  const image = await createImageBitmap(
    new Blob([task.buffer], { type: task.mimeType }),
  );
  try {
    const faceBox = faceBoxFromLandmarks(
      detector.detect(image).faceLandmarks?.[0],
      image.width,
      image.height,
    );
    if (!faceBox && task.noFace === "error")
      return {
        type: "error",
        id: task.id,
        code: "NO_FACE",
        message: "No reliable face was found in the photo",
      };

    const cropRect = getCropRect({
      sourceWidth: image.width,
      sourceHeight: image.height,
      width: task.width,
      height: task.height,
      faceArea: task.faceArea,
      faceBox: faceBox ?? guessFaceBox(image.width, image.height),
    });
    const width = task.resize ? task.width : cropRect.width;
    const height = task.resize ? task.height : cropRect.height;

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create a canvas for the crop");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image,
      cropRect.x,
      cropRect.y,
      cropRect.width,
      cropRect.height,
      0,
      0,
      width,
      height,
    );

    const backgroundRemoved =
      task.removeBackground && clearBackground(ctx, await getSegmenter());
    if (task.outputType === "image/jpeg") {
      // JPEG has no clear pixels, and they would come out black.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
    }

    const blob = await canvas.convertToBlob({
      type: task.outputType,
      quality: task.quality,
    });
    return {
      type: "result",
      id: task.id,
      buffer: await blob.arrayBuffer(),
      mimeType: blob.type,
      width,
      height,
      faceBox,
      cropRect,
      backgroundRemoved,
    };
  } finally {
    image.close();
  }
}

/** Makes everything but the person clear. Returns false if it sees no person. */
function clearBackground(
  ctx: OffscreenCanvasRenderingContext2D,
  segmenter: PersonSegmenter,
): boolean {
  const { canvas } = ctx;
  const { width, height } = canvas;
  const result = segmenter.segment(canvas);
  let alpha: Uint8ClampedArray;
  try {
    const mask = result.confidenceMasks?.at(-1);
    if (!mask) throw new Error("The background model gave no result");
    alpha = buildAlpha(
      mask.getAsFloat32Array(),
      mask.width,
      mask.height,
      width,
      height,
    );
  } finally {
    result.close();
  }
  if (!alpha.some((a) => a > 127)) return false;

  const pixels = ctx.getImageData(0, 0, width, height);
  // Photos that are already partly clear stay so.
  for (let i = 0; i < alpha.length; i++)
    pixels.data[i * 4 + 3] = Math.min(pixels.data[i * 4 + 3], alpha[i]);
  ctx.putImageData(pixels, 0, 0);
  return true;
}
