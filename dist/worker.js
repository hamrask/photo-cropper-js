// The worker: loads the models once each, then crops the photos it is sent.
import { FaceLandmarker, FilesetResolver, ImageSegmenter, } from "@mediapipe/tasks-vision";
import { processTask } from "./process.js";
const scope = self;
let setup;
let runtime;
let detector = null;
let segmenter = null;
const text = (error) => error instanceof Error ? error.message : String(error);
async function loadDetector() {
    const load = async (asModule) => {
        runtime = await FilesetResolver.forVisionTasks(setup.wasmPath, asModule);
        return FaceLandmarker.createFromOptions(runtime, {
            baseOptions: { modelAssetPath: setup.modelPath },
            numFaces: 1,
            minFaceDetectionConfidence: setup.minConfidence,
            minFacePresenceConfidence: setup.minConfidence,
        });
    };
    try {
        return await load(true);
    }
    catch (error) {
        // Some bundlers turn this into a classic worker, which can't load modules.
        return load(false).catch(() => {
            throw error;
        });
    }
}
/** Loads the background model on first use. A failed load is tried again. */
function getSegmenter() {
    segmenter ??= ImageSegmenter.createFromOptions({
        ...runtime,
        // MediaPipe needs its loader script to run once per model, and a browser
        // runs the same module address only once. The query makes it a new one.
        wasmLoaderPath: `${runtime.wasmLoaderPath}?background`,
    }, {
        baseOptions: { modelAssetPath: setup.backgroundModelPath },
        outputConfidenceMasks: true,
        outputCategoryMask: false,
    }).catch((error) => {
        segmenter = null;
        throw new Error(`The background model didn't load: ${text(error)}`);
    });
    return segmenter;
}
scope.addEventListener("message", async ({ data }) => {
    if (data.type === "init") {
        try {
            setup = data;
            detector = await loadDetector();
            scope.postMessage({ type: "ready" });
        }
        catch (error) {
            scope.postMessage({ type: "init-error", message: text(error) });
        }
        return;
    }
    try {
        if (!detector)
            throw new Error("The face model is not loaded");
        const reply = await processTask(data, detector, getSegmenter);
        scope.postMessage(reply, reply.type === "result" ? [reply.buffer] : []);
    }
    catch (error) {
        scope.postMessage({ type: "error", id: data.id, message: text(error) });
    }
});
