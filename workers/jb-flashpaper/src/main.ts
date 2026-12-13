import { setupScenes } from "./scenes";
import { setupSound } from "./sound";

setupSound(document.querySelector<HTMLButtonElement>(".sound")!);
const phone = document.querySelector<HTMLElement>("main .phone")!;
const rotateScenes = setupScenes(phone);
const preview = document.querySelector("dialog")!;
const expand = phone.querySelector<HTMLButtonElement>(".expand")!;
const canvas = document.querySelector("canvas")!;
const control = document.querySelector<HTMLButtonElement>(".motion")!;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let paused = motion.matches;
let scene: ReturnType<typeof loadScene> | undefined;

// Leave the static background in place until motion is requested.
async function loadScene() {
  const context = canvas.getContext("webgl2", { alpha: false, depth: false, powerPreference: "low-power" });
  if (!context) return;
  const { lightPaper } = await import("./fire");
  return lightPaper(canvas, context);
}

function isPlaying() {
  return !paused && !document.hidden && !preview.open;
}

async function updatePlayback() {
  control.classList.toggle("paused", paused);
  control.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
  const playing = isPlaying();
  rotateScenes(playing);
  if (!scene && !playing) return;
  try {
    const setPlaying = await (scene ??= loadScene());
    setPlaying?.(isPlaying());
  } catch (error) {
    console.warn("Using the still Flashpaper background.", error);
  }
}

if (typeof preview.showModal === "function") {
  expand.hidden = false;
  expand.addEventListener("click", () => {
    // If tapped during a crossfade, open the incoming frame.
    const current = phone.querySelector("img:last-of-type")!;
    preview.querySelector(".phone")!.prepend(current.cloneNode());
    preview.showModal();
    updatePlayback();
  });
  preview.addEventListener("click", () => preview.close());
  preview.addEventListener("close", () => {
    preview.querySelector("img")?.remove();
    updatePlayback();
  });
}

control.hidden = false;
control.addEventListener("click", () => {
  paused = !paused;
  updatePlayback();
});
motion.addEventListener("change", () => {
  paused = motion.matches;
  updatePlayback();
});
document.addEventListener("visibilitychange", updatePlayback);
canvas.addEventListener("webglcontextlost", updatePlayback);
canvas.addEventListener("webglcontextrestored", updatePlayback);
updatePlayback();
