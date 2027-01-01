import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { DEFAULT_FACE_AREA } from "../dist/index.js";
import { processTask } from "../dist/process.js";

let drawn, filled, closed, pixels;
beforeEach(() => {
  drawn = [];
  filled = [];
  closed = 0;
  pixels = null;
  globalThis.createImageBitmap = async () => ({
    width: 1000,
    height: 1200,
    close: () => closed++,
  });
  globalThis.OffscreenCanvas = class {
    constructor(width, height) {
      Object.assign(this, { width, height });
    }
    getContext() {
      return {
        canvas: this,
        getImageData: (x, y, w, h) => ({
          data: new Uint8ClampedArray(w * h * 4).fill(255),
        }),
        putImageData: (image) => (pixels = image.data),
        drawImage: (_, ...rest) => drawn.push(rest),
        fillRect: (...rest) => filled.push(rest),
      };
    }
    // Like a browser: a type it can't write becomes a PNG.
    async convertToBlob({ type }) {
      return new Blob(["crop"], {
        type: type === "image/gif" ? "image/png" : type,
      });
    }
  };
});
afterEach(() => {
  delete globalThis.createImageBitmap;
  delete globalThis.OffscreenCanvas;
});

const face = Array.from({ length: 30 }, (_, i) => ({
  x: i % 2 ? 0.4 : 0.6,
  y: i % 3 ? 0.3 : 0.5,
}));
const sees = { detect: () => ({ faceLandmarks: [face] }) };
const blind = { detect: () => ({ faceLandmarks: [] }) };
const noSegmenter = () =>
  assert.fail("loaded the background model for nothing");
const task = {
  type: "task",
  id: 9,
  buffer: new ArrayBuffer(1),
  mimeType: "image/jpeg",
  width: 300,
  height: 400,
  faceArea: DEFAULT_FACE_AREA,
  resize: true,
  noFace: "center",
  removeBackground: false,
  outputType: "image/jpeg",
  quality: 0.9,
};

test("gives exactly the size asked for", async () => {
  const r = await processTask(task, sees, noSegmenter);
  assert.deepEqual([r.width, r.height], [300, 400]);
  const { x, y, width, height } = r.cropRect;
  assert.deepEqual(drawn, [[x, y, width, height, 0, 0, 300, 400]]);
  assert.ok(Math.abs(width / height - 0.75) < 0.005);
  assert.equal(Math.round(r.faceBox.x), 400);
  assert.equal(closed, 1);
});

test("keeps the photo's own pixels with resize off", async () => {
  const r = await processTask({ ...task, resize: false }, sees, noSegmenter);
  assert.deepEqual([r.width, r.height], [r.cropRect.width, r.cropRect.height]);
  assert.notEqual(r.width, 300);
});

test("puts white behind a JPEG only, and reports the type it wrote", async () => {
  assert.equal(
    (await processTask(task, sees, noSegmenter)).mimeType,
    "image/jpeg",
  );
  assert.equal(filled.length, 1);
  assert.equal(
    (await processTask({ ...task, outputType: "image/gif" }, sees, noSegmenter))
      .mimeType,
    "image/png",
  );
  assert.equal(filled.length, 1);
});

test("without a face it crops the middle, or stops if asked to", async () => {
  const r = await processTask(task, blind, noSegmenter);
  assert.equal(r.faceBox, null);
  assert.ok(Math.abs(r.cropRect.x + r.cropRect.width / 2 - 500) < 2);
  const e = await processTask({ ...task, noFace: "error" }, blind, noSegmenter);
  assert.equal(e.code, "NO_FACE");
  assert.equal(closed, 2);
});

test("frees the photo when the model fails", async () => {
  await assert.rejects(
    processTask(task, {
      detect() {
        throw new Error("gpu");
      },
    }),
    /gpu/,
  );
  assert.equal(closed, 1);
});

/** A model that says the middle half of the photo, side to side, is a person. */
function fakeSegmenter(person = (x) => x >= 64 && x < 192) {
  const s = { closed: 0 };
  s.segment = () => ({
    confidenceMasks: [
      {
        width: 256,
        height: 256,
        getAsFloat32Array: () =>
          Float32Array.from({ length: 256 * 256 }, (_, i) =>
            person(i % 256) ? 0.98 : 0.02,
          ),
      },
    ],
    close: () => s.closed++,
  });
  return s;
}

test("clears the background and keeps the person", async () => {
  const segmenter = fakeSegmenter();
  const r = await processTask(
    { ...task, removeBackground: true, outputType: "image/png" },
    sees,
    async () => segmenter,
  );
  assert.equal(r.backgroundRemoved, true);
  assert.equal(r.mimeType, "image/png");
  const alphaAt = (x, y) => pixels[(y * 300 + x) * 4 + 3];
  assert.equal(alphaAt(150, 200), 255);
  assert.equal(alphaAt(10, 200), 0);
  assert.equal(alphaAt(290, 200), 0);
  assert.equal(segmenter.closed, 1);
  assert.equal(filled.length, 0);
});

test("leaves the photo alone when it sees no person", async () => {
  const r = await processTask(
    { ...task, removeBackground: true },
    blind,
    async () => fakeSegmenter(() => false),
  );
  assert.equal(r.backgroundRemoved, false);
  assert.equal(pixels, null);
});

test("says so when the background model can't load", async () => {
  await assert.rejects(
    processTask({ ...task, removeBackground: true }, sees, async () => {
      throw new Error("404");
    }),
    /404/,
  );
  assert.equal(closed, 1);
});
