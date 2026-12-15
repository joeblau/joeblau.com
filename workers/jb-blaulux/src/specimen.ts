const specimen = document.querySelector<HTMLElement>("#specimen")!;
const sample = document.querySelector<HTMLInputElement>("#sample")!;
const size = document.querySelector<HTMLInputElement>("#size")!;
const spacing = document.querySelector<HTMLInputElement>("#spacing")!;
const swatches = document.querySelectorAll<HTMLButtonElement>("[data-color]");
const context = document.createElement("canvas").getContext("2d")!;
const stage = document.querySelector<HTMLElement>(".stage")!;
context.font = "1000px Blaulux";
let preferredSize: number | undefined;

export function glyphCenter(glyph: string) {
  const bounds = context.measureText(glyph);
  return (bounds.actualBoundingBoxAscent - bounds.actualBoundingBoxDescent) / 2000;
}

function updateRange(range: HTMLInputElement, unit: string) {
  const value = range.value + unit;
  document.querySelector<HTMLOutputElement>(`output[for=${range.id}]`)!.value = value;
  range.setAttribute("aria-valuetext", value);
  const fill = (range.valueAsNumber - Number(range.min)) / (Number(range.max) - Number(range.min));
  range.style.setProperty("--fill", `${fill * 100}%`);
}

// Measure at one em on the font's 1000-unit grid so the guides and the
// slider stay in sync when a new string needs a smaller type size.
function fit() {
  const text = sample.value || sample.defaultValue;
  const tracking = spacing.valueAsNumber / 100;
  const width = context.measureText(text).width / 1000 + [...text].length * tracking;
  const available = sample.clientWidth;
  const ceiling = Math.min(available * 0.34, stage.clientHeight * 0.8, 540);
  const maximum = Math.min(ceiling, (available - 4) / width);
  size.max = String(Math.max(17, Math.floor(maximum)));
  size.valueAsNumber = Math.round(Math.min(preferredSize ?? available * 0.28, maximum));
  specimen.style.setProperty("--size", size.value + "px");
  sample.style.letterSpacing = tracking + "em";
  updateRange(size, "px");
  updateRange(spacing, "%");
}

function setColor(color: string) {
  specimen.dataset.theme = color;
  swatches.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.color === color)));
}

swatches.forEach((button) => button.addEventListener("click", () => setColor(button.dataset.color!)));
sample.addEventListener("input", fit);
// Make the first tap a quick way to replace the demo. Later taps place the caret.
sample.addEventListener("click", () => {
  if (sample.value === sample.defaultValue && sample.selectionStart === sample.selectionEnd) {
    sample.select();
  }
}, { once: true });
sample.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === "Escape") sample.blur();
});
sample.addEventListener("blur", () => {
  if (!sample.value.trim()) {
    sample.value = sample.defaultValue;
    fit();
  }
});
document.querySelector("#edit-text")!.addEventListener("click", () => {
  sample.focus();
  sample.select();
});
size.addEventListener("input", () => {
  preferredSize = size.valueAsNumber;
  fit();
});
spacing.addEventListener("input", fit);
document.querySelector("#reset-text")!.addEventListener("click", () => {
  preferredSize = undefined;
  spacing.value = spacing.defaultValue;
  sample.value = sample.defaultValue;
  setColor("blue");
  fit();
});
new ResizeObserver(fit).observe(stage);
document.fonts.ready.then(fit);
