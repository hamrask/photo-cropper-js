// Runs the worker file itself, with a stand-in for MediaPipe.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const log = (globalThis.mediapipe = {
  loads: [],
  failModel: null,
  failModule: false,
});
const standIn = `
  const log = globalThis.mediapipe;
  export const FilesetResolver = {
    forVisionTasks: async (path, asModule) => ({ wasmLoaderPath: path + (asModule ? "/module.js" : "/classic.js") }),
  };
  const make = (kind) => ({
    async createFromOptions(files, options) {
      log.loads.push([kind, files.wasmLoaderPath, options.baseOptions.modelAssetPath]);
      if (log.failModule && files.wasmLoaderPath.includes("module")) throw new Error("no modules here");
      if (log.failModel === kind) throw new Error("404");
      return { detect: () => ({ faceLandmarks: [] }), segment: () => ({ confidenceMasks: [], close() {} }) };
    },
  });
  export const FaceLandmarker = make("face");
  export const ImageSegmenter = make("background");
`;
registerHooks({
  resolve: (name, context, next) =>
    name === "@mediapipe/tasks-vision"
      ? {
          url: `data:text/javascript,${encodeURIComponent(standIn)}`,
          shortCircuit: true,
        }
      : next(name, context),
});

const replies = [];
let listener;
globalThis.self = {
  postMessage: (m) => replies.push(m),
  addEventListener: (_, l) => (listener = l),
};
globalThis.createImageBitmap = async () => ({
  width: 100,
  height: 100,
  close() {},
});
await import("../dist/worker.js");

async function send(data) {
  replies.length = 0;
  log.loads.length = 0;
  await listener({ data });
  return replies.at(-1);
}
const init = {
  type: "init",
  wasmPath: "/wasm",
  modelPath: "/face.task",
  backgroundModelPath: "/bg.tflite",
  minConfidence: 0.85,
};
const task = {
  type: "task",
  id: 4,
  buffer: new ArrayBuffer(1),
  mimeType: "image/jpeg",
  width: 10,
  height: 10,
  faceArea: { x: 0, y: 0, width: 1, height: 1 },
  noFace: "error",
};

test("reports a face model that can't load, with the first reason", async () => {
  log.failModel = "face";
  assert.deepEqual(await send(init), { type: "init-error", message: "404" });
  assert.deepEqual(await send(task), {
    type: "error",
    id: 4,
    message: "The face model is not loaded",
  });
  log.failModel = null;
});

test("falls back to the classic runtime", async () => {
  log.failModule = true;
  assert.deepEqual(await send(init), { type: "ready" });
  assert.deepEqual(
    log.loads.map((l) => l[1]),
    ["/wasm/module.js", "/wasm/classic.js"],
  );
  log.failModule = false;
});

test("loads the face model first, and the background model only when asked", async () => {
  assert.deepEqual(await send(init), { type: "ready" });
  assert.deepEqual(log.loads, [["face", "/wasm/module.js", "/face.task"]]);
  assert.equal((await send(task)).code, "NO_FACE");
  assert.deepEqual(log.loads, []);

  globalThis.OffscreenCanvas = class {
    getContext() {
      return { canvas: this, drawImage() {} };
    }
  };
  const clear = {
    ...task,
    noFace: "center",
    resize: true,
    removeBackground: true,
  };
  log.failModel = "background";
  assert.match(
    (await send(clear)).message,
    /background model didn't load: 404/,
  );
  log.failModel = null;
  assert.match(
    (await send(clear)).message,
    /gave no result/,
    "a failed load is tried again",
  );
  // A new address each time the loader runs for another model.
  assert.deepEqual(log.loads, [
    ["background", "/wasm/module.js?background", "/bg.tflite"],
  ]);
  await send(clear);
  assert.deepEqual(log.loads, [], "and a good one is kept");
});
