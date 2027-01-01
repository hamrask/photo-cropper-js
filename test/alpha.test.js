import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAlpha } from "../dist/alpha.js";

const W = 100;
const H = 120;
const isPerson = (x, y) => x >= 25 && x < 75 && y >= 20;
const mask = (fn = isPerson) =>
  Float32Array.from({ length: W * H }, (_, i) =>
    fn(i % W, Math.floor(i / W)) ? 1 : 0,
  );

test("keeps the person and clears the rest", () => {
  const a = buildAlpha(mask(), W, H, W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // The edge is softened by one pixel, so look just past it.
      const edge =
        Math.min(Math.abs(x - 24.5), Math.abs(x - 74.5), Math.abs(y - 19.5)) <
        1.5;
      if (!edge)
        assert.equal(a[y * W + x], isPerson(x, y) ? 255 : 0, `${x},${y}`);
    }
});

test("follows a mask of another size than the photo", () => {
  const a = buildAlpha(mask(), W, H, W * 3, H * 3);
  assert.equal(a[150 * W * 3 + 150], 255);
  assert.equal(a[150 * W * 3 + 20], 0);
});

test("drops specks that aren't part of the person", () => {
  const a = buildAlpha(
    mask((x, y) => isPerson(x, y) || (x < 4 && y < 4)),
    W,
    H,
    W,
    H,
  );
  assert.equal(a[1 * W + 1], 0);
});

test("turns down a mask of the wrong size", () => {
  assert.throws(
    () => buildAlpha(new Float32Array(10), W, H, W, H),
    /unexpected size/,
  );
});
