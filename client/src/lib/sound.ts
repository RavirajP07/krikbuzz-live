// Subtle synthesized broadcast audio cues (zero external MP3 dependencies)

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function tone(
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  gainVal: number,
) {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(gainVal, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

export function playEventSound(kind: 'four' | 'six' | 'wicket') {
  try {
    if (kind === 'four') {
      tone(523.25, 0, 0.14, 'triangle', 0.09);
      tone(659.25, 0.09, 0.22, 'triangle', 0.11);
    } else if (kind === 'six') {
      tone(523.25, 0, 0.13, 'triangle', 0.1);
      tone(659.25, 0.08, 0.13, 'triangle', 0.11);
      tone(783.99, 0.16, 0.16, 'triangle', 0.12);
      tone(1046.5, 0.25, 0.34, 'sine', 0.12);
    } else {
      tone(329.63, 0, 0.18, 'sawtooth', 0.07);
      tone(246.94, 0.14, 0.28, 'sawtooth', 0.08);
    }
  } catch {
    // Ignore autoplay errors silently
  }
}
