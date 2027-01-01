# Photo cropper

Finds the face in a photo and crops around it to the size you want. It can clear the background too. It runs in the browser, in background workers, on one photo or many. Photos never leave the page.

- [Install](#install)
- [Use it](#use-it)
- [Crop options](#crop-options)
- [Cropper options](#cropper-options)
- [Setup with Vite](#setup-with-vite)
- [Host the files yourself](#host-the-files-yourself)
- [Good to know](#good-to-know)
- [Credits](#credits)

## Install

It isn't on npm yet, so install it from GitHub:

```sh
npm install git+https://github.com/hamrask/photo-cropper-js.git
```

With Vite, also add the [one setting below](#setup-with-vite).

## Use it

```js
import { PhotoCropper } from "photo-cropper-js";

const cropper = new PhotoCropper();

const { blob, faceFound } = await cropper.crop(file, {
  width: 413,
  height: 531,
});
```

The result is an image of exactly `width` by `height` pixels.

Each `PhotoCropper` loads the face model (about 4 MB) once, so keep one and reuse it. Call `cropper.destroy()` when you are finished with it.

`crop` takes the photo itself, as a `File` or `Blob`. It doesn't take a file path or a web address, but both are a line or two away.

### A photo the user picks

```html
<input id="photo" type="file" accept="image/*" />
<img id="result" alt="Cropped photo" />
```

```js
document.querySelector("#photo").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  const { blob } = await cropper.crop(file, { width: 413, height: 531 });
  document.querySelector("#result").src = URL.createObjectURL(blob);
});
```

### A photo from a web address

```js
const response = await fetch("https://example.com/photo.jpg");
if (!response.ok) throw new Error(`Couldn't get the photo: ${response.status}`);

const { blob } = await cropper.crop(await response.blob(), {
  width: 413,
  height: 531,
});
```

If the photo is on another domain, such as an S3 bucket, that server has to allow your site in its CORS settings. Otherwise the browser blocks the `fetch`.

### Upload the result

```js
const form = new FormData();
form.append("photo", blob, "photo.jpg");
await fetch("/api/photos", { method: "POST", body: form });
```

### Many photos

```js
const cropper = new PhotoCropper({ workers: 4 });

const items = await cropper.cropAll(files, {
  width: 413,
  height: 531,
  onItem: (item, done, total) => console.log(`${done} of ${total}`),
});

for (const { input, result, error } of items) {
  if (error) console.warn(input.name, error.message);
  else if (!result.faceFound) console.warn(input.name, "needs a look");
}
```

One bad photo doesn't stop the others.

### Clear the background

```js
await cropper.crop(file, { width: 413, height: 531, removeBackground: true });
```

This gives a PNG with a clear background. Add `type: "image/jpeg"` for a white one. The model for it (about 250 KB) loads the first time you use it.

## Crop options

For `crop(photo, options)` and `cropAll(photos, options)`:

| Option | Default | What it does |
| --- | --- | --- |
| `width`, `height` | required | Size of the finished photo, in whole pixels |
| `faceArea` | `DEFAULT_FACE_AREA` | Where the face goes, see below |
| `resize` | `true` | `false` keeps the photo's own pixels, and `width` and `height` only set the shape |
| `removeBackground` | `false` | Clears everything behind the person |
| `type` | the input's type | `"image/jpeg"`, `"image/png"` or `"image/webp"` |
| `quality` | `0.92` | JPEG or WebP quality, 0 to 1 |
| `noFace` | `"center"` | `"center"` crops the middle and sets `faceFound` to false. `"error"` rejects |
| `onItem` | none | `cropAll` only: `(item, done, total)` as each photo finishes |

`faceArea` is the part of the finished photo that the face, from forehead to chin, should fit in. All four values are fractions from 0 to 1. This is the default:

```js
{ x: 0.285, y: 0.21, width: 0.43, height: 0.41 }
```

Make it smaller to show more of the person, or larger to zoom in. When the face is close to the photo's edge, the crop gets as near to this as it can.

### The result

| Field | What it is |
| --- | --- |
| `blob` | The finished image. `blob.type` says which kind |
| `width`, `height` | Its size in pixels |
| `faceFound` | False when the crop is a centred guess |
| `faceBox` | The face in the original photo, in pixels, or `null` |
| `cropRect` | The part of the original photo that was kept, in pixels |
| `backgroundRemoved` | False if it wasn't asked for, or no person was seen |

A `cropRect` smaller than the size you asked for means the photo was enlarged, so it may look soft.

## Cropper options

For `new PhotoCropper(options)`:

| Option | Default | What it does |
| --- | --- | --- |
| `workers` | `1` | How many photos to crop at once. Each worker takes memory |
| `minConfidence` | `0.85` | How sure the model must be that it sees a face, 0 to 1 |
| `wasmPath` | jsDelivr | Folder with MediaPipe's runtime |
| `modelPath` | Google storage | Address of `face_landmarker.task` |
| `backgroundModelPath` | Google storage | Address of `selfie_segmenter.tflite` |
| `createWorker` | built in | Makes the worker your own way |

Its other methods:

- `ready()` waits for the face model. It rejects if the model can't load.
- `cancelPending()` drops the photos that haven't started.
- `destroy()` stops the workers.

Failures are a `PhotoCropperError` with a `code`: `NO_FACE`, `CROP_FAILED`, `LOAD_FAILED` or `CANCELLED`. Wrong options give a `RangeError`.

## Only the crop maths

If you already know where the face is, `getCropRect` works out the crop. It needs no model, and runs in Node too:

```js
import { getCropRect } from "photo-cropper-js";

getCropRect({
  sourceWidth: 3000,
  sourceHeight: 4000,
  width: 413,
  height: 531,
  faceBox: { x: 1210, y: 880, width: 620, height: 800 },
});
```

## Setup with Vite

Vite's dev server moves packages, which breaks the link to the worker file. Leave this one out:

```js
// vite.config.js
export default {
  optimizeDeps: { exclude: ["photo-cropper-js"] },
};
```

If your setup can't load the worker by itself, pass your own:

```js
import CropWorker from "photo-cropper-js/worker?worker";

new PhotoCropper({ createWorker: () => new CropWorker() });
```

## Host the files yourself

By default the browser downloads MediaPipe's runtime from jsDelivr and the models from Google. To serve them from your own site:

1. Copy the `wasm` folder from `node_modules/@mediapipe/tasks-vision`. It must be version `TASKS_VISION_VERSION`.
2. Download the models from `DEFAULT_MODEL_PATH` and `DEFAULT_BACKGROUND_MODEL_PATH`. This package exports all three names.
3. Point the cropper at them:

```js
new PhotoCropper({
  wasmPath: "/mediapipe/wasm",
  modelPath: "/mediapipe/face_landmarker.task",
  backgroundModelPath: "/mediapipe/selfie_segmenter.tflite",
});
```

## Good to know

- **Groups:** it uses one face, the one the model is surest of. Everyone in the crop counts as the person when the background is cleared.
- **Tilted heads:** the photo isn't rotated.
- **Official photos:** it doesn't check any country's passport rules.
- **Browsers:** it needs module workers and `OffscreenCanvas`, which current Chrome, Edge, Firefox and Safari have.

## Work on it

```sh
npm install
npm run check     # build, then tests (Node 22.15 or newer)
```

Commit `dist` along with your changes, because installing from GitHub uses it as it is.

To try the library on your own photos, run `npm run build` here, then in `example/`: `npm install` and `npm run dev`.

## Credits

- **Cardflow:** this library started as the photo cropper in Cardflow, an ID card app.
- **[MediaPipe](https://github.com/google-ai-edge/mediapipe)** by Google runs the models, through `@mediapipe/tasks-vision` (Apache 2.0).
- **MediaPipe Face Landmarker** by Google finds the face (Apache 2.0).
- **MediaPipe Selfie Segmentation** by Google separates the person from the background (Apache 2.0).

None of these files are copied into this repo. [THIRD_PARTY.md](THIRD_PARTY.md) has the details.

## Licence

Not chosen yet. Until there is one, all rights are reserved.
