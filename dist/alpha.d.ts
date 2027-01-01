/**
 * Turns the model's person mask, where each value says how likely a pixel is
 * to be part of a person (0 to 1), into one alpha value per photo pixel.
 */
export declare function buildAlpha(mask: Float32Array, maskWidth: number, maskHeight: number, width: number, height: number): Uint8ClampedArray;
