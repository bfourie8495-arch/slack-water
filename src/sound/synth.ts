import type { Strand } from './sounds';

/** Four seconds of hiss, for everything that isn't a note. */
export function hiss(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Build one sound and set it going. `pitch` shifts all of it, so the same gun twice isn't exactly the same sound. */
export function strike(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer, strands: readonly Strand[], pitch = 1): void {
  for (const { wave, from, to = from, lasts, at = 0, rise = 0.004, loud } of strands) {
    const start = ctx.currentTime + at;
    const end = start + lasts;
    const slide = (param: AudioParam) => {
      param.setValueAtTime(from * pitch, start);
      param.exponentialRampToValueAtTime(to * pitch, end);
    };
    const fade = ctx.createGain();
    fade.gain.setValueAtTime(0, start);
    fade.gain.linearRampToValueAtTime(loud, start + rise);
    fade.gain.exponentialRampToValueAtTime(0.001, end);
    fade.connect(out);

    if (wave) {
      const tone = new OscillatorNode(ctx, { type: wave });
      slide(tone.frequency);
      tone.connect(fade);
      tone.start(start);
      tone.stop(end);
    } else {
      const source = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
      const filter = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.8 });
      slide(filter.frequency);
      source.connect(filter).connect(fade);
      source.start(start, Math.random() * noise.duration);
      source.stop(end);
    }
  }
}

/** Waves, for as long as the water's in. Silent until something turns the returned gain up. */
export function waves(ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer): GainNode {
  const level = new GainNode(ctx, { gain: 0 });
  const swell = new GainNode(ctx, { gain: 0.65 });
  const source = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 850, Q: 0.3 });
  // Slow enough to breathe with.
  const breath = new OscillatorNode(ctx, { frequency: 0.17 });
  breath.connect(new GainNode(ctx, { gain: 0.35 })).connect(swell.gain);
  source.connect(filter).connect(swell).connect(level).connect(out);
  source.start();
  breath.start();
  return level;
}
