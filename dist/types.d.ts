export type Box = {
    x: number;
    y: number;
    width: number;
    height: number;
};
export type OutputType = "image/jpeg" | "image/png" | "image/webp";
export type CropResult = {
    /** The cropped photo. `blob.type` says which kind of image it is. */
    blob: Blob;
    /** Size of the cropped photo in pixels. */
    width: number;
    height: number;
    /** False when no reliable face was found and the crop is a centred guess. */
    faceFound: boolean;
    /** The face in the original photo, in pixels, or null when none was found. */
    faceBox: Box | null;
    /** The part of the original photo that was kept, in pixels. */
    cropRect: Box;
    /** True when the background was cleared. Stays false if no person was seen. */
    backgroundRemoved: boolean;
};
/** What to do with a photo in which no reliable face is found. */
export type NoFace = "center" | "error";
export type InitMessage = {
    type: "init";
    wasmPath: string;
    modelPath: string;
    backgroundModelPath: string;
    minConfidence: number;
};
export type TaskMessage = {
    type: "task";
    id: number;
    buffer: ArrayBuffer;
    /** The type of the photo in `buffer`. */
    mimeType: string;
    width: number;
    height: number;
    faceArea: Box;
    resize: boolean;
    noFace: NoFace;
    removeBackground: boolean;
    outputType: string;
    quality: number;
};
export type WorkerReply = {
    type: "ready";
} | {
    type: "init-error";
    message: string;
} | {
    type: "error";
    id: number;
    message: string;
    code?: "NO_FACE";
} | {
    type: "result";
    id: number;
    buffer: ArrayBuffer;
    mimeType: string;
    width: number;
    height: number;
    faceBox: Box | null;
    cropRect: Box;
    backgroundRemoved: boolean;
};
