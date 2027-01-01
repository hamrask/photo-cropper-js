import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_FACE_AREA, getCropRect } from "../dist/index.js";
import { faceBoxFromLandmarks, guessFaceBox } from "../dist/geometry.js";

const photo = { sourceWidth: 3000, sourceHeight: 4000 };
const faceBox = { x: 1210, y: 880, width: 620, height: 800 };

test("gives the shape asked for, with the face in the face area", () => {
  for (const [width, height] of [
    [413, 531],
    [600, 600],
    [300, 400],
    [400, 300],
  ]) {
    const r = getCropRect({ ...photo, width, height, faceBox });
    assert.ok(Math.abs(r.width / r.height - width / height) < 0.005);
    const a = DEFAULT_FACE_AREA;
    const centerX = (faceBox.x + faceBox.width / 2 - r.x) / r.width;
    const centerY = (faceBox.y + faceBox.height / 2 - r.y) / r.height;
    assert.ok(Math.abs(centerX - (a.x + a.width / 2)) < 0.002);
    assert.ok(Math.abs(centerY - (a.y + a.height / 2)) < 0.002);
    assert.ok(faceBox.width / r.width <= a.width + 0.002);
    assert.ok(faceBox.height / r.height <= a.height + 0.002);
  }
});

test("only the shape of width and height matters to the crop", () => {
  assert.deepEqual(
    getCropRect({ ...photo, width: 350, height: 450, faceBox }),
    getCropRect({ ...photo, width: 3500, height: 4500, faceBox }),
  );
});

test("a smaller face area zooms out", () => {
  const small = { x: 0.4, y: 0.3, width: 0.2, height: 0.2 };
  const near = getCropRect({ ...photo, width: 400, height: 500, faceBox });
  const far = getCropRect({
    ...photo,
    width: 400,
    height: 500,
    faceBox,
    faceArea: small,
  });
  assert.ok(far.width > near.width);
});

test("gives known crops for known face areas", () => {
  const crop = (width, height, x, y, w, h) =>
    getCropRect({
      ...photo,
      width,
      height,
      faceBox,
      faceArea: { x, y, width: w, height: h },
    });
  assert.deepEqual(crop(600, 600, 0.25, 0.26, 0.5, 0.38), {
    x: 467,
    y: 333,
    width: 2105,
    height: 2105,
  });
  assert.deepEqual(crop(413, 531, 0.29, 0.21, 0.43, 0.41), {
    x: 754,
    y: 470,
    width: 1518,
    height: 1951,
  });
  assert.deepEqual(crop(3600, 7200, 0.28, 0.03, 0.44, 0.2), {
    x: 520,
    y: 0,
    width: 2000,
    height: 4000,
  });
});

test("never leaves the photo, for faces at any edge and of any size", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5000; i++) {
    const w = 50 + Math.floor(random() * 4000);
    const h = 50 + Math.floor(random() * 4000);
    const fw = w * (0.05 + random() * 0.9);
    const fh = h * (0.05 + random() * 0.9);
    const r = getCropRect({
      sourceWidth: w,
      sourceHeight: h,
      width: 200 + (i % 7) * 100,
      height: 200 + (i % 5) * 100,
      faceBox: {
        x: random() * (w - fw),
        y: random() * (h - fh),
        width: fw,
        height: fh,
      },
    });
    assert.ok(r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0);
    // Each value is rounded by itself, so allow one pixel.
    assert.ok(r.x + r.width <= w + 1 && r.y + r.height <= h + 1);
  }
});

test("crops the centre without a face", () => {
  assert.deepEqual(
    getCropRect({ sourceWidth: 1000, sourceHeight: 500, width: 1, height: 1 }),
    { x: 250, y: 0, width: 500, height: 500 },
  );
  const g = guessFaceBox(1000, 1000);
  assert.equal(g.x + g.width / 2, 500);
});

test("accepts believable landmarks and turns down the rest", () => {
  const points = (x1, y1, x2, y2, n = 30, visibility = 0) =>
    Array.from({ length: n }, (_, i) => ({
      x: i % 2 ? x1 : x2,
      y: i % 3 ? y1 : y2,
      visibility,
    }));
  const box = faceBoxFromLandmarks(points(0.25, 0.25, 0.5, 0.5), 1000, 800);
  assert.deepEqual(box, { x: 250, y: 200, width: 250, height: 200 });
  assert.equal(faceBoxFromLandmarks(undefined, 10, 10), null);
  assert.equal(faceBoxFromLandmarks([], 10, 10), null);
  assert.equal(
    faceBoxFromLandmarks(points(0.25, 0.25, 0.5, 0.5, 10), 1000, 800),
    null,
    "too few",
  );
  assert.equal(
    faceBoxFromLandmarks(points(0.25, 0.25, 0.5, 0.5, 30, 0.3), 1000, 800),
    null,
    "hidden",
  );
  assert.equal(
    faceBoxFromLandmarks(points(0.5, 0.5, 0.55, 0.55), 1000, 1000),
    null,
    "tiny",
  );
  assert.equal(
    faceBoxFromLandmarks(points(0.1, 0.5, 0.9, 0.6), 1000, 1000),
    null,
    "too wide",
  );
});
