// Decoding the full clip once lets the audio engine loop it without a network gap.
export function setupSound(toggle: HTMLButtonElement) {
  if (!window.AudioContext) return;
  let context: AudioContext | undefined;
  let buffer: Promise<AudioBuffer> | undefined;
  let volume: GainNode | undefined;
  let fadeOut: number | undefined;
  let enabled = true;

  // Browsers can leave resume() pending until it runs inside a user gesture.
  function unlock(event: Event) {
    if (event.target instanceof Node && toggle.contains(event.target)) return;
    play();
  }

  async function play() {
    if (!enabled || document.hidden) return;
    clearTimeout(fadeOut);
    try {
      const ctx = context ??= new AudioContext();
      await ctx.resume();
      if (ctx.state !== "running") return;
      document.removeEventListener("click", unlock);
      document.removeEventListener("keydown", unlock);
      if (!enabled || document.hidden) return;
      buffer ??= fetch("/kindling.mp3")
        .then((response) => response.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data));
      const sound = await buffer;
      if (!enabled || document.hidden) return;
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
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError") return;
      enabled = false;
      toggle.setAttribute("aria-pressed", "false");
      void context?.close();
      context = undefined;
      buffer = undefined;
      volume = undefined;
      console.warn("Fire sounds unavailable.", error);
    }
  }

  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    enabled = !enabled;
    toggle.setAttribute("aria-pressed", String(enabled));
    if (enabled) {
      play();
    } else if (context) {
      volume?.gain.setTargetAtTime(0, context.currentTime, 0.04);
      fadeOut = window.setTimeout(() => context?.suspend(), 250);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) context?.suspend();
    else if (enabled) play();
  });
  document.addEventListener("click", unlock);
  document.addEventListener("keydown", unlock);
  play();
}
