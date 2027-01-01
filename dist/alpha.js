/**
 * Turns the model's person mask, where each value says how likely a pixel is
 * to be part of a person (0 to 1), into one alpha value per photo pixel.
 */
export function buildAlpha(mask, maskWidth, maskHeight, width, height) {
    if (mask.length !== maskWidth * maskHeight)
        throw new Error("The person mask has an unexpected size");
    const alpha = new Uint8ClampedArray(width * height);
    // The mask can differ in size from the photo, so take the nearest mask pixel.
    for (let y = 0; y < height; y++) {
        const maskY = Math.floor((y * maskHeight) / height);
        for (let x = 0; x < width; x++) {
            const maskX = Math.floor((x * maskWidth) / width);
            alpha[y * width + x] = maskToAlpha(mask[maskY * maskWidth + maskX]);
        }
    }
    return refineAlphaMask(removeIsolatedForegroundIslands(alpha, width, height), width, height);
}
function maskToAlpha(maskValue) {
    const threshold = 0.4;
    const feather = 0.2;
    if (maskValue <= threshold - feather)
        return 0;
    if (maskValue >= threshold + feather)
        return 255;
    const t = (maskValue - (threshold - feather)) / (feather * 2);
    return Math.max(0, Math.min(255, Math.round(t * 255)));
}
// Drops foreground blobs not connected to the main subject (segmentation noise).
function removeIsolatedForegroundIslands(alpha, width, height) {
    const total = width * height;
    const labels = new Int32Array(total).fill(-1);
    const isForeground = (i) => alpha[i] > 127;
    const sizes = [];
    const stack = new Int32Array(total);
    for (let start = 0; start < total; start++) {
        if (labels[start] !== -1 || !isForeground(start))
            continue;
        const label = sizes.length;
        let size = 0;
        let sp = 0;
        stack[sp++] = start;
        labels[start] = label;
        while (sp > 0) {
            const i = stack[--sp];
            size++;
            const x = i % width;
            const y = (i - x) / width;
            const neighbors = [
                x > 0 ? i - 1 : -1,
                x < width - 1 ? i + 1 : -1,
                y > 0 ? i - width : -1,
                y < height - 1 ? i + width : -1,
            ];
            for (const n of neighbors) {
                if (n >= 0 && labels[n] === -1 && isForeground(n)) {
                    labels[n] = label;
                    stack[sp++] = n;
                }
            }
        }
        sizes.push(size);
    }
    if (sizes.length <= 1)
        return alpha;
    const largestLabel = sizes.indexOf(Math.max(...sizes));
    const minKeepSize = Math.max(50, sizes[largestLabel] * 0.01);
    const out = new Uint8ClampedArray(alpha);
    for (let i = 0; i < total; i++) {
        const label = labels[i];
        if (label !== -1 && label !== largestLabel && sizes[label] < minKeepSize) {
            out[i] = 0;
        }
    }
    return out;
}
function refineAlphaMask(alpha, width, height) {
    // One-pass local max filter protects thin hair/edges without block artifacts.
    const dilated = new Uint8ClampedArray(alpha.length);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let maxA = 0;
            for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
                for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
                    const v = alpha[yy * width + xx];
                    if (v > maxA)
                        maxA = v;
                }
            }
            dilated[y * width + x] = maxA;
        }
    }
    // Blend original and dilated alpha to keep edges natural.
    const out = new Uint8ClampedArray(alpha.length);
    for (let i = 0; i < alpha.length; i++) {
        out[i] = Math.round(alpha[i] * 0.7 + dilated[i] * 0.3);
    }
    return out;
}
