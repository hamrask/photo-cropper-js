import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_FACE_AREA,
  PhotoCropper,
  PhotoCropperError,
} from "../dist/index.js";

/** Stands in for the browser's Worker. `reply` decides what each photo gets. */
function fakeWorkers(reply, { init = { type: "ready" } } = {}) {
  const made = [];
  const createWorker = () => {
    const w = {
      tasks: [],
      terminated: false,
      terminate() {
        this.terminated = true;
      },
      postMessage(m) {
        if (m.type === "init") {
          this.init = m;
          if (init) setTimeout(() => this.onmessage({ data: init }));
          return;
        }
        this.tasks.push(m);
        const answer = reply(m, this);
        if (answer)
          setTimeout(
            () => this.onmessage({ data: { id: m.id, ...answer } }),
            1,
          );
      },
    };
    made.push(w);
    return w;
  };
  return { made, createWorker };
}
const ok = (m, more = {}) => ({
  type: "result",
  buffer: m.buffer,
  mimeType: m.mimeType,
  faceBox: { x: 1, y: 2, width: 3, height: 4 },
  width: 35,
  height: 45,
  cropRect: { x: 0, y: 0, width: 70, height: 90 },
  backgroundRemoved: false,
  ...more,
});
const photo = (name, type = "image/jpeg") => new File([name], name, { type });
const size = { width: 35, height: 45 };

test("crops a photo and reports the face", async () => {
  const { createWorker, made } = fakeWorkers((m) => ok(m));
  const cropper = new PhotoCropper({
    workers: 1,
    createWorker,
    wasmPath: "/mp/wasm/",
    modelPath: "/mp/m.task",
  });
  await cropper.ready();
  const r = await cropper.crop(photo("a.jpg"), size);
  assert.equal(r.faceFound, true);
  assert.deepEqual([r.width, r.height], [35, 45]);
  assert.equal(await r.blob.text(), "a.jpg");
  assert.equal(made[0].init.minConfidence, 0.85);
  assert.equal(made[0].init.wasmPath, "/mp/wasm");
  cropper.destroy();
  assert.equal(made[0].terminated, true);
});

test("says when the crop is a centred guess", async () => {
  const { createWorker } = fakeWorkers((m) => ok(m, { faceBox: null }));
  const r = await new PhotoCropper({ workers: 1, createWorker }).crop(
    photo("a.jpg"),
    size,
  );
  assert.equal(r.faceFound, false);
});

test("a batch spreads over the workers, keeps order and outlives bad photos", async () => {
  const { createWorker, made } = fakeWorkers((m) =>
    m.id % 5 === 0 ? { type: "error", message: "broken" } : ok(m),
  );
  const cropper = new PhotoCropper({ workers: 3, createWorker });
  const files = Array.from({ length: 20 }, (_, i) => photo(`${i}.jpg`));
  const seen = [];
  const items = await cropper.cropAll(files, {
    ...size,
    onItem: (_, done, total) => seen.push([done, total]),
  });
  assert.deepEqual(
    items.map((i) => i.input.name),
    files.map((f) => f.name),
  );
  assert.equal(items.filter((i) => i.error).length, 4);
  assert.equal(items.filter((i) => i.result).length, 16);
  assert.ok(items[4].error instanceof PhotoCropperError);
  assert.equal(items[4].error.code, "CROP_FAILED");
  assert.match(items[4].error.message, /broken/);
  assert.deepEqual(seen.at(-1), [20, 20]);
  assert.ok(made.every((w) => w.tasks.length > 0));
});

test("sends each worker one photo at a time", async () => {
  let busy = 0;
  const { createWorker } = fakeWorkers((m, w) => {
    assert.equal(++busy, 1);
    setTimeout(() => {
      busy--;
      w.onmessage({ data: { id: m.id, ...ok(m) } });
    }, 2);
  });
  await new PhotoCropper({ workers: 1, createWorker }).cropAll(
    [photo("a"), photo("b"), photo("c")],
    size,
  );
});

test("an unreadable file fails alone", async () => {
  const { createWorker } = fakeWorkers((m) => ok(m));
  const bad = photo("bad.jpg");
  bad.arrayBuffer = () => Promise.reject(new Error("gone"));
  const [a, b] = await new PhotoCropper({ workers: 1, createWorker }).cropAll(
    [bad, photo("b.jpg")],
    size,
  );
  assert.match(a.error.message, /Could not read the file: gone/);
  assert.ok(b.result);
});

test("passes on a missing face as NO_FACE", async () => {
  const { createWorker, made } = fakeWorkers(() => ({
    type: "error",
    code: "NO_FACE",
    message: "none",
  }));
  const cropper = new PhotoCropper({ workers: 1, createWorker });
  await assert.rejects(
    cropper.crop(photo("a.jpg"), { ...size, noFace: "error" }),
    { code: "NO_FACE" },
  );
  assert.equal(made[0].tasks[0].noFace, "error");
});

test("a model that can't load rejects ready() and waiting photos", async () => {
  const { createWorker } = fakeWorkers(() => null, {
    init: { type: "init-error", message: "404" },
  });
  const cropper = new PhotoCropper({ workers: 2, createWorker });
  const waiting = cropper.crop(photo("a.jpg"), size);
  await assert.rejects(cropper.ready(), { code: "LOAD_FAILED" });
  await assert.rejects(waiting, { code: "LOAD_FAILED" });
  await assert.rejects(cropper.crop(photo("b.jpg"), size), {
    code: "LOAD_FAILED",
  });
});

test("a crashed worker loses its own photo and the others carry on", async () => {
  const { createWorker, made } = fakeWorkers((m, w) => {
    if (w === made[0]) {
      setTimeout(() => w.onerror({ message: "out of memory" }));
      return null;
    }
    return ok(m);
  });
  const items = await new PhotoCropper({ workers: 2, createWorker }).cropAll(
    ["a", "b", "c", "d"].map((n) => photo(n)),
    size,
  );
  assert.equal(items.filter((i) => i.error).length, 1);
  assert.equal(items.filter((i) => i.result).length, 3);
});

test("cancelPending drops what waits and finishes what runs", async () => {
  const { createWorker } = fakeWorkers((m) => ok(m));
  const cropper = new PhotoCropper({ workers: 1, createWorker });
  await cropper.ready();
  const all = cropper.cropAll([photo("a"), photo("b"), photo("c")], size);
  cropper.cancelPending();
  const items = await all;
  assert.ok(items[0].result);
  assert.equal(items[1].error.code, "CANCELLED");
  assert.equal(items[2].error.code, "CANCELLED");
  assert.ok(await cropper.crop(photo("d"), size));
});

test("destroy rejects everything, and later calls too", async () => {
  const { createWorker } = fakeWorkers(() => null);
  const cropper = new PhotoCropper({ workers: 1, createWorker });
  await cropper.ready();
  const running = cropper.crop(photo("a"), size);
  cropper.destroy();
  await assert.rejects(running, { code: "CANCELLED" });
  await assert.rejects(cropper.crop(photo("b"), size), {
    code: "CANCELLED",
  });
});

test("sends the settings on, with the defaults filled in", async () => {
  const { createWorker, made } = fakeWorkers((m) => ok(m));
  const cropper = new PhotoCropper({ createWorker });
  assert.equal(made.length, 1, "one worker unless asked for more");
  await cropper.crop(photo("a.png", "image/png"), { width: 300, height: 400 });
  const faceArea = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
  await cropper.crop(photo("b.png", "image/png"), {
    width: 300,
    height: 400,
    faceArea,
    resize: false,
    type: "image/webp",
    quality: 0.5,
    noFace: "error",
  });
  const [first, second] = made[0].tasks;
  assert.deepEqual(
    [
      first.width,
      first.height,
      first.resize,
      first.outputType,
      first.quality,
      first.noFace,
    ],
    [300, 400, true, "image/png", 0.92, "center"],
  );
  assert.deepEqual(first.faceArea, { ...DEFAULT_FACE_AREA });
  assert.deepEqual(
    [second.resize, second.outputType, second.quality, second.noFace],
    [false, "image/webp", 0.5, "error"],
  );
  assert.deepEqual(second.faceArea, faceArea);
});

test("removing the background gives a PNG unless told otherwise", async () => {
  const { createWorker, made } = fakeWorkers((m) => ok(m));
  const cropper = new PhotoCropper({ createWorker });
  await cropper.crop(photo("a.jpg"), { ...size, removeBackground: true });
  await cropper.crop(photo("a.jpg"), {
    ...size,
    removeBackground: true,
    type: "image/jpeg",
  });
  assert.deepEqual(
    made[0].tasks.map((t) => [t.removeBackground, t.outputType]),
    [
      [true, "image/png"],
      [true, "image/jpeg"],
    ],
  );
});

test("turns down wrong settings", async () => {
  const { createWorker } = fakeWorkers((m) => ok(m));
  assert.throws(
    () => new PhotoCropper({ workers: 0, createWorker }),
    RangeError,
  );
  assert.throws(
    () => new PhotoCropper({ minConfidence: 85, createWorker }),
    RangeError,
  );
  const cropper = new PhotoCropper({ createWorker });
  const bad = [
    {},
    { width: 300 },
    { width: 0, height: 400 },
    { width: 35.5, height: 45 },
    { width: "300", height: 400 },
    { ...size, quality: 92 },
    { ...size, faceArea: { x: 0.5, y: 0, width: 0.6, height: 0.5 } },
    { ...size, faceArea: { x: 0.5, y: 0, width: 0, height: 0.5 } },
    { ...size, faceArea: { x: 0.5 } },
  ];
  for (const options of bad) {
    await assert.rejects(cropper.crop(photo("a"), options), RangeError);
    await assert.rejects(cropper.cropAll([photo("a")], options), RangeError);
  }
  await cropper.crop(photo("a"), {
    ...size,
    faceArea: { x: 0.1, y: 0.3, width: 0.9, height: 0.7 },
  });
});
