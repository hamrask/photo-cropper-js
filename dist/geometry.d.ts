import type { Box } from "./types.js";
/**
 * Where the face goes when the caller doesn't say: in the middle, a little
 * above centre, as on most ID photos. Fractions of the crop, from 0 to 1.
 */
export declare const DEFAULT_FACE_AREA: Readonly<Box>;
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
export declare function getCropRect({ sourceWidth: srcWidth, sourceHeight: srcHeight, width, height, faceBox, faceArea, }: CropRectInput): Box;
type Landmark = {
    x: number;
    y: number;
    visibility?: number;
};
/** Turns face landmarks (0 to 1) into a pixel box, or null if they look wrong. */
export declare function faceBoxFromLandmarks(landmarks: readonly Landmark[] | undefined, width: number, height: number): Box | null;
/** Where a face usually is in a portrait. Used when none was found. */
export declare function guessFaceBox(width: number, height: number): Box;
export {};
