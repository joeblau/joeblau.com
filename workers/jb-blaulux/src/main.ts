import characters from "./characters.json";
import { glyphCenter } from "./specimen";

const filters = document.querySelectorAll<HTMLButtonElement>(".filters button");
const grid = document.querySelector<HTMLElement>("#grid")!;
const dialog = document.querySelector("dialog")!;
const character = document.querySelector<HTMLElement>("#character")!;
const code = document.querySelector<HTMLElement>("#unicode")!;
const copy = document.querySelector<HTMLButtonElement>("#copy")!;

function groupOf(glyph: string) {
  if (/[A-Za-z]/.test(glyph)) return "letters";
  if (/\p{N}/u.test(glyph)) return "numbers";
  if (/\p{Script=Latin}/u.test(glyph) && /[\p{Lu}\p{Ll}]/u.test(glyph)) return "latin";
  return "symbols";
}

let glyphs: string[] = [];
let current = 0;
let timer: number;

function showGlyph(index: number) {
  current = (index + glyphs.length) % glyphs.length;
  const glyph = glyphs[current];
  character.textContent = glyph;
  // Center the ink even for a comma or a high accent.
  character.style.transform = `translateY(${glyphCenter(glyph) - 0.35}em)`;
  code.textContent = "U+" + glyph.codePointAt(0)!.toString(16).padStart(4, "0").toUpperCase();
  copy.textContent = "Copy glyph";
  if (!dialog.open) dialog.showModal();
}

function showGroup(filter: HTMLButtonElement) {
  filters.forEach((button) => button.setAttribute("aria-pressed", String(button === filter)));
  glyphs = [...characters].filter((glyph) => groupOf(glyph) === filter.value);
  grid.replaceChildren(...glyphs.map((glyph, index) => {
    const button = document.createElement("button");
    button.textContent = glyph;
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => showGlyph(index));
    return button;
  }));
}

filters.forEach((filter) => filter.addEventListener("click", () => showGroup(filter)));
showGroup(filters[0]);
dialog.querySelector("#close")!.addEventListener("click", () => dialog.close());
dialog.querySelector("#previous")!.addEventListener("click", () => showGlyph(current - 1));
dialog.querySelector("#next")!.addEventListener("click", () => showGlyph(current + 1));
dialog.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") showGlyph(current - 1);
  if (event.key === "ArrowRight") showGlyph(current + 1);
});
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(glyphs[current]);
    copy.textContent = "Copied";
  } catch {
    window.getSelection()?.selectAllChildren(character);
    copy.textContent = "Select and copy";
  }
  clearTimeout(timer);
  timer = window.setTimeout(() => { copy.textContent = "Copy glyph"; }, 1600);
});
