let ctx: AudioContext | null = null, out: GainNode, noise: AudioBuffer;
export function initAudio() {
  if (ctx) { void ctx.resume(); return; }
  ctx = new AudioContext();
  out = ctx.createGain(); out.gain.value = 0.35; out.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function env(vol: number, dur: number) {
  const g = ctx!.createGain(), t = ctx!.currentTime;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(out);
  return g;
}
function tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'square') {
  if (!ctx) return;
  const o = ctx.createOscillator(), t = ctx.currentTime;
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(env(vol, dur)); o.start(); o.stop(t + dur);
}
function hiss(freq: number, dur: number, vol: number) {
  if (!ctx) return;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noise; f.type = 'lowpass'; f.frequency.value = freq;
  s.connect(f); f.connect(env(vol, dur)); s.start(0, Math.random() * 0.4, dur);
}
export const sfx = {
  rifle: () => { hiss(3200, 0.12, 0.5); tone(420, 90, 0.09, 0.22, 'sawtooth'); },
  shotgun: () => { hiss(1800, 0.32, 1); tone(180, 40, 0.22, 0.5, 'sawtooth'); },
  enemy: (d: number) => { const v = Math.max(0.04, 0.35 - d * 0.009); hiss(1500, 0.1, v); tone(260, 120, 0.08, v * 0.5); },
  step: (d: number) => { if (d < 22) hiss(500, 0.07, 0.4 * (1 - d / 22)); },
  hit: () => tone(1500, 1100, 0.05, 0.16, 'triangle'),
  head: () => { tone(2200, 1500, 0.09, 0.28, 'triangle'); },
  kill: () => { tone(660, 660, 0.09, 0.2, 'triangle'); setTimeout(() => tone(990, 990, 0.16, 0.22, 'triangle'), 80); },
  hurt: () => { hiss(700, 0.15, 0.5); tone(160, 80, 0.12, 0.25); },
  dash: () => { hiss(5000, 0.22, 0.35); tone(300, 900, 0.16, 0.12, 'sine'); },
  boom: () => { hiss(600, 0.7, 1.4); tone(120, 30, 0.5, 0.7, 'sine'); },
  reload: () => { tone(500, 300, 0.05, 0.15); setTimeout(() => tone(700, 500, 0.05, 0.15), 180); },
  pick: () => tone(700, 1200, 0.08, 0.16, 'sine'),
  deny: () => tone(200, 150, 0.12, 0.16),
  ult: () => { tone(200, 1200, 0.5, 0.3, 'sawtooth'); },
  tick: () => tone(900, 900, 0.06, 0.18, 'sine'),
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, f, 0.25, 0.22, 'triangle'), i * 110)),
  lose: () => [330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, f * 0.95, 0.35, 0.25, 'triangle'), i * 180)),
};
