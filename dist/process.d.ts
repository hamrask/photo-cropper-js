import type { TaskMessage, WorkerReply } from "./types.js";
export type FaceDetector = {
    detect(image: ImageBitmap): {
        faceLandmarks?: {
            x: number;
            y: number;
            visibility?: number;
        }[][];
    };
};
type Mask = {
    width: number;
    height: number;
    getAsFloat32Array(): Float32Array;
};
export type PersonSegmenter = {
    segment(image: OffscreenCanvas): {
        confidenceMasks?: Mask[];
        close(): void;
    };
};
/** Crops one photo. Runs inside the worker. */
export declare function processTask(task: TaskMessage, detector: FaceDetector, getSegmenter: () => Promise<PersonSegmenter>): Promise<Extract<WorkerReply, {
    type: "result" | "error";
}>>;
export {};
