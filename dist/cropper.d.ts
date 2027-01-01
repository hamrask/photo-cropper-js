import type { Box, CropResult, NoFace, OutputType } from "./types.js";
/** The @mediapipe/tasks-vision version the worker uses. The wasm files must match it. */
export declare const TASKS_VISION_VERSION = "0.10.35";
export declare const DEFAULT_WASM_PATH = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
export declare const DEFAULT_MODEL_PATH = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
export declare const DEFAULT_BACKGROUND_MODEL_PATH = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";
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
export type BatchItem = {
    input: Blob;
    result: CropResult;
    error?: undefined;
} | {
    input: Blob;
    result?: undefined;
    error: Error;
};
export type BatchOptions = CropOptions & {
    /** Called as each photo finishes, in the order they finish. */
    onItem?: (item: BatchItem, done: number, total: number) => void;
};
export declare class PhotoCropperError extends Error {
    readonly code: "NO_FACE" | "CROP_FAILED" | "LOAD_FAILED" | "CANCELLED";
    name: string;
    constructor(message: string, code: "NO_FACE" | "CROP_FAILED" | "LOAD_FAILED" | "CANCELLED");
}
/**
 * Finds the face in each photo and crops around it, in background workers.
 * Each worker loads the model once, so keep one PhotoCropper and reuse it.
 */
export declare class PhotoCropper {
    #private;
    constructor(options?: PhotoCropperOptions);
    /** Resolves when the first worker can crop. Rejects if none could load. */
    ready(): Promise<void>;
    /** Crops one photo. Rejects with a PhotoCropperError if it can't. */
    crop(input: Blob, options: CropOptions): Promise<CropResult>;
    /**
     * Crops many photos. One bad photo doesn't stop the rest: its item has an
     * `error` instead of a `result`. Items come back in the input's order.
     */
    cropAll(inputs: Iterable<Blob>, { onItem, ...options }: BatchOptions): Promise<BatchItem[]>;
    /** Drops the photos still waiting. Ones already being cropped finish. */
    cancelPending(): void;
    /** Stops the workers and frees the model. The cropper can't be used after. */
    destroy(): void;
}
