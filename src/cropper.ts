import { DEFAULT_FACE_AREA } from "./geometry.js";
import type {
  Box,
  CropResult,
  InitMessage,
  NoFace,
  OutputType,
  TaskMessage,
  WorkerReply,
} from "./types.js";

/** The @mediapipe/tasks-vision version the worker uses. The wasm files must match it. */
export const TASKS_VISION_VERSION = "0.10.35";
export const DEFAULT_WASM_PATH = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
export const DEFAULT_MODEL_PATH =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export const DEFAULT_BACKGROUND_MODEL_PATH =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";

export type PhotoCropperOptions = {
  /**
   * How many photos to crop at once. Default: 1. Each worker loads the model
   * and takes memory, so raise it for batches, not for single photos.
   */
  workers?: number;
  /** How sure the model must be that it sees a face, 0 to 1. Default: 0.85. */
  minConfidence?: number;
  /** Folder with MediaPipe's wasm files. Default: the jsDelivr CDN. */
  wasmPath?: string;
  /** Address of face_landmarker.task. Default: Google's model storage. */
  modelPath?: string;
  /**
   * Address of selfie_segmenter.tflite, loaded the first time a background is
   * removed. Default: Google's model storage.
   */
  backgroundModelPath?: string;
  /** Makes the worker yourself, for a bundler or page that needs its own way. */
  createWorker?: () => Worker;
};

export type CropOptions = {
  /** Width of the finished photo, in pixels. */
  width: number;
  /** Height of the finished photo, in pixels. */
  height: number;
  /**
   * The part of the finished photo that the face should fit in, as fractions
   * from 0 to 1. Default: `DEFAULT_FACE_AREA`.
   */
  faceArea?: Box;
  /**
   * Default: true, which gives exactly `width` x `height` pixels. False keeps
   * the photo's own pixels, and `width` and `height` only set the shape.
   */
  resize?: boolean;
  /** Default: "center", which crops the middle and sets `faceFound` to false. */
  noFace?: NoFace;
  /**
   * Default: false. True clears everything behind the person. A JPEG can't be
   * clear, so with `type: "image/jpeg"` the background turns white.
   */
  removeBackground?: boolean;
  /**
   * Default: PNG when the background is removed, and otherwise the input's own
   * type, or PNG if the browser can't write that.
   */
  type?: OutputType;
  /** JPEG or WebP quality, 0 to 1. Default: 0.92. */
  quality?: number;
};

export type BatchItem =
  | { input: Blob; result: CropResult; error?: undefined }
  | { input: Blob; result?: undefined; error: Error };

export type BatchOptions = CropOptions & {
  /** Called as each photo finishes, in the order they finish. */
  onItem?: (item: BatchItem, done: number, total: number) => void;
};

export class PhotoCropperError extends Error {
  override name = "PhotoCropperError";
  constructor(
    message: string,
    readonly code: "NO_FACE" | "CROP_FAILED" | "LOAD_FAILED" | "CANCELLED",
  ) {
    super(message);
  }
}

type Settings = Omit<TaskMessage, "type" | "id" | "buffer" | "mimeType">;

type Job = {
  id: number;
  input: Blob;
  settings: Settings;
  resolve: (result: CropResult) => void;
  reject: (error: Error) => void;
};

type Slot = { worker: Worker; ready: boolean; job: Job | null };

function requireInRange(name: string, value: number) {
  if (!(value >= 0 && value <= 1))
    throw new RangeError(`${name} must be between 0 and 1`);
}

function requireSize(name: string, value: number) {
  if (!Number.isInteger(value) || value < 1)
    throw new RangeError(
      `${name} must be a whole number of pixels, at least 1`,
    );
}

/** Checks the options and fills in the defaults. */
function readSettings(options: CropOptions, inputType: string): Settings {
  const {
    width,
    height,
    faceArea = DEFAULT_FACE_AREA,
    quality = 0.92,
  } = options;
  requireSize("width", width);
  requireSize("height", height);
  requireInRange("quality", quality);
  for (const side of ["x", "y", "width", "height"] as const)
    requireInRange(`faceArea.${side}`, faceArea[side]);
  if (
    faceArea.width === 0 ||
    faceArea.height === 0 ||
    faceArea.x + faceArea.width > 1 + 1e-9 ||
    faceArea.y + faceArea.height > 1 + 1e-9
  )
    throw new RangeError("faceArea must have a size and stay inside the photo");
  const removeBackground = options.removeBackground ?? false;
  return {
    width,
    height,
    faceArea: { ...faceArea },
    resize: options.resize ?? true,
    noFace: options.noFace ?? "center",
    removeBackground,
    outputType:
      options.type ??
      (removeBackground ? "image/png" : inputType || "image/jpeg"),
    quality,
  };
}

/**
 * Finds the face in each photo and crops around it, in background workers.
 * Each worker loads the model once, so keep one PhotoCropper and reuse it.
 */
export class PhotoCropper {
  #slots: Slot[] = [];
  #queue: Job[] = [];
  #nextId = 1;
  #closed: PhotoCropperError | null = null;
  #ready: Promise<void>;
  #settleReady!: { resolve: () => void; reject: (error: Error) => void };

  constructor(options: PhotoCropperOptions = {}) {
    const minConfidence = options.minConfidence ?? 0.85;
    requireInRange("minConfidence", minConfidence);
    const count = options.workers ?? 1;
    if (!Number.isInteger(count) || count < 1)
      throw new RangeError("workers must be a whole number of at least 1");

    this.#ready = new Promise((resolve, reject) => {
      this.#settleReady = { resolve, reject };
    });
    // A caller who never awaits ready() still hears about it from crop().
    this.#ready.catch(() => {});

    const init: InitMessage = {
      type: "init",
      wasmPath: absolute(options.wasmPath ?? DEFAULT_WASM_PATH).replace(
        /\/+$/,
        "",
      ),
      modelPath: absolute(options.modelPath ?? DEFAULT_MODEL_PATH),
      backgroundModelPath: absolute(
        options.backgroundModelPath ?? DEFAULT_BACKGROUND_MODEL_PATH,
      ),
      minConfidence,
    };
    for (let i = 0; i < count; i++) {
      const worker = options.createWorker
        ? options.createWorker()
        : new Worker(new URL("./worker.js", import.meta.url), {
            type: "module",
          });
      const slot: Slot = { worker, ready: false, job: null };
      worker.onmessage = (event: MessageEvent<WorkerReply>) =>
        this.#onReply(slot, event.data);
      worker.onerror = (event) =>
        this.#dropSlot(slot, event.message || "The worker could not be loaded");
      this.#slots.push(slot);
      worker.postMessage(init);
    }
  }

  /** Resolves when the first worker can crop. Rejects if none could load. */
  ready(): Promise<void> {
    return this.#ready;
  }

  /** Crops one photo. Rejects with a PhotoCropperError if it can't. */
  crop(input: Blob, options: CropOptions): Promise<CropResult> {
    return new Promise((resolve, reject) => {
      if (this.#closed) throw this.#closed;
      this.#queue.push({
        id: this.#nextId++,
        input,
        settings: readSettings(options, input.type),
        resolve,
        reject,
      });
      this.#next();
    });
  }

  /**
   * Crops many photos. One bad photo doesn't stop the rest: its item has an
   * `error` instead of a `result`. Items come back in the input's order.
   */
  async cropAll(
    inputs: Iterable<Blob>,
    { onItem, ...options }: BatchOptions,
  ): Promise<BatchItem[]> {
    const list = [...inputs];
    readSettings(options, ""); // wrong settings should fail once, not per photo
    let done = 0;
    return Promise.all(
      list.map(async (input) => {
        let item: BatchItem;
        try {
          item = { input, result: await this.crop(input, options) };
        } catch (error) {
          item = { input, error: error as Error };
        }
        onItem?.(item, ++done, list.length);
        return item;
      }),
    );
  }

  /** Drops the photos still waiting. Ones already being cropped finish. */
  cancelPending(): void {
    const error = new PhotoCropperError("Cancelled", "CANCELLED");
    for (const job of this.#queue.splice(0)) job.reject(error);
  }

  /** Stops the workers and frees the model. The cropper can't be used after. */
  destroy(): void {
    this.#close(
      new PhotoCropperError("The cropper was destroyed", "CANCELLED"),
    );
  }

  #next() {
    for (const slot of this.#slots) {
      if (!slot.ready || slot.job) continue;
      const job = this.#queue.shift();
      if (!job) return;
      slot.job = job;
      void this.#send(slot, job);
    }
  }

  async #send(slot: Slot, job: Job) {
    try {
      const buffer = await job.input.arrayBuffer();
      if (slot.job !== job) return; // destroyed while reading the file
      const message: TaskMessage = {
        type: "task",
        id: job.id,
        buffer,
        mimeType: job.input.type || "image/jpeg",
        ...job.settings,
      };
      slot.worker.postMessage(message, [buffer]);
    } catch (error) {
      if (slot.job !== job) return;
      slot.job = null;
      job.reject(
        new PhotoCropperError(
          `Could not read the file: ${(error as Error)?.message ?? error}`,
          "CROP_FAILED",
        ),
      );
      this.#next();
    }
  }

  #onReply(slot: Slot, reply: WorkerReply) {
    if (reply.type === "ready") {
      slot.ready = true;
      this.#settleReady.resolve();
      this.#next();
      return;
    }
    if (reply.type === "init-error") {
      this.#dropSlot(slot, reply.message);
      return;
    }
    const job = slot.job;
    if (!job || job.id !== reply.id) return;
    slot.job = null;
    if (reply.type === "error") {
      job.reject(
        new PhotoCropperError(reply.message, reply.code ?? "CROP_FAILED"),
      );
    } else {
      job.resolve({
        blob: new Blob([reply.buffer], { type: reply.mimeType }),
        width: reply.width,
        height: reply.height,
        faceFound: reply.faceBox !== null,
        faceBox: reply.faceBox,
        cropRect: reply.cropRect,
        backgroundRemoved: reply.backgroundRemoved,
      });
    }
    this.#next();
  }

  /** A worker that failed to load or crashed. The others carry on. */
  #dropSlot(slot: Slot, message: string) {
    if (!this.#slots.includes(slot)) return;
    slot.worker.terminate();
    this.#slots = this.#slots.filter((s) => s !== slot);
    slot.job?.reject(new PhotoCropperError(message, "CROP_FAILED"));
    slot.job = null;
    if (this.#slots.length === 0)
      this.#close(
        new PhotoCropperError(
          `No worker is running: ${message}`,
          "LOAD_FAILED",
        ),
      );
  }

  #close(error: PhotoCropperError) {
    if (this.#closed) return;
    this.#closed = error;
    for (const slot of this.#slots) {
      slot.worker.terminate();
      slot.job?.reject(error);
      slot.job = null;
    }
    this.#slots = [];
    for (const job of this.#queue.splice(0)) job.reject(error);
    this.#settleReady.reject(error);
  }
}

/** A worker resolves "/models/x" against its own address, so settle it here. */
function absolute(path: string): string {
  const base = globalThis.location?.href;
  return base ? new URL(path, base).href : path;
}
