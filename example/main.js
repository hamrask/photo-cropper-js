import { PhotoCropper } from "photo-cropper-js";

const $ = (id) => document.getElementById(id);
const say = (text) => ($("status").textContent = text);

const cropper = new PhotoCropper({ workers: 2 });
cropper.ready().then(
  () => say("Ready. Choose some photos."),
  (error) => say(error.message),
);

function show({ input, result, error }) {
  const figure = document.createElement("figure");
  const caption = document.createElement("figcaption");
  caption.textContent = error
    ? `${input.name}: ${error.message}`
    : `${input.name}${result.faceFound ? "" : " (no face found)"}`;
  if (result) {
    const img = new Image();
    img.src = URL.createObjectURL(result.blob);
    img.alt = input.name;
    figure.append(img);
  }
  figure.append(caption);
  return figure;
}

document.querySelector("form").addEventListener("change", async () => {
  const files = [...$("files").files];
  if (!files.length) return;
  try {
    const items = await cropper.cropAll(files, {
      width: $("width").valueAsNumber,
      height: $("height").valueAsNumber,
      removeBackground: $("background").checked,
      onItem: (_, done, total) => say(`Cropped ${done} of ${total}`),
    });
    $("photos").replaceChildren(...items.map(show));
  } catch (error) {
    say(error.message);
  }
});
