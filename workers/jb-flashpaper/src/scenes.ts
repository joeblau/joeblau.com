const scenes = [
  ["golden-gate", "the Golden Gate Bridge"],
  ["paris", "the Eiffel Tower at sunset"],
  ["fuji", "Mount Fuji and cherry blossoms"],
  ["aurora", "the northern lights over Norway"],
  ["manhattan", "the Empire State Building"],
  ["cappadocia", "hot air balloons over Cappadocia"],
  ["lake", "a turquoise alpine lake"],
];

export function setupScenes(phone: HTMLElement) {
  // Shuffle once per visit so every view appears before the first one repeats.
  const order = scenes.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  let index = 0;
  let timer: number | undefined;
  let transition: Animation | undefined;
  let loading = false;

  function nextScene() {
    const [name, description] = order[index];
    index = (index + 1) % order.length;
    const image = new Image(660, 1435);
    image.src = `/scenes/${name}.webp`;
    image.alt = `Flashpaper frames ${description}. Activity, weather and location controls are on the left. The edit lock sits above text, music and drawing tools on the right. Six groups and two friends appear below.`;
    return image;
  }

  let screen = nextScene();
  phone.prepend(screen);

  async function advance() {
    if (loading || transition) return;
    loading = true;
    const next = nextScene();
    try {
      await next.decode();
    } catch {
      return; // Keep the current photo if the next one is unavailable.
    } finally {
      loading = false;
    }
    if (!timer) return;
    screen.after(next);
    transition = next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 850, easing: "ease-in-out" });
    await transition.finished;
    screen.remove();
    screen = next;
    transition = undefined;
  }

  return (playing: boolean) => {
    window.clearInterval(timer);
    timer = playing ? window.setInterval(advance, 6500) : undefined;
    if (!playing) transition?.finish();
  };
}
