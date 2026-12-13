// Decoding the full clip once lets the audio engine loop it without a network gap.
export function setupSound(toggle: HTMLButtonElement) {
  if (!window.AudioContext) return;
  let context: AudioContext | undefined;
  let buffer: Promise<AudioBuffer> | undefined;
  let volume: GainNode | undefined;
  let fadeOut: number | undefined;
  // Wanting sound and the browser actually playing it are separate states.
  let requested = true;

  function isPlaying() {
    return requested && !document.hidden && context?.state === "running" && !!volume;
  }

  function syncToggle() {
    toggle.setAttribute("aria-pressed", String(isPlaying()));
  }

  // Browsers can leave resume() pending until it runs inside a user gesture.
  function unlock(event: Event) {
    if (event.target instanceof Node && toggle.contains(event.target)) return;
    play();
  }

  async function play() {
    if (!requested || document.hidden) return;
    clearTimeout(fadeOut);
    try {
      if (!context || context.state === "closed") {
        context = new AudioContext();
        context.onstatechange = syncToggle;
        volume = undefined;
      }
      const ctx = context;
      await ctx.resume();
      if (ctx !== context || ctx.state !== "running") return;
      document.removeEventListener("click", unlock);
      document.removeEventListener("keydown", unlock);
      if (!requested || document.hidden) return;
      buffer ??= fetch("/kindling.mp3")
        .then((response) => response.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data));
      const sound = await buffer;
      if (ctx !== context || !requested || document.hidden) return;
      if (!volume) {
        volume = ctx.createGain();
        volume.gain.value = 0;
        const source = ctx.createBufferSource();
        source.buffer = sound;
        source.loop = true;
        source.connect(volume).connect(ctx.destination);
        source.start();
      }
      volume.gain.setTargetAtTime(1, ctx.currentTime, 0.13);
      syncToggle();
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError") return;
      requested = false;
      syncToggle();
      void context?.close();
      context = undefined;
      buffer = undefined;
      volume = undefined;
      console.warn("Fire sounds unavailable.", error);
    }
  }

  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    if (!isPlaying()) {
      requested = true;
      play();
    } else if (context && volume) {
      requested = false;
      syncToggle();
      volume.gain.setTargetAtTime(0, context.currentTime, 0.04);
      fadeOut = window.setTimeout(() => context?.suspend(), 250);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      syncToggle();
      context?.suspend();
    } else {
      play();
    }
  });
  document.addEventListener("click", unlock);
  document.addEventListener("keydown", unlock);
  play();
}
