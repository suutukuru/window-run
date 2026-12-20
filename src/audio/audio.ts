// WebAudio による効果音・環境音・BGM の合成（外部音源ファイルなし。すべてオリジナル）
type SongId = 'title' | 'morning' | 'sunset' | 'night' | 'result' | 'none';

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface Song { bpm: number; chords: number[][]; bass: number[]; arp: boolean; drums: number; lead?: number[]; swing: number; key: number }
const SONGS: Record<Exclude<SongId, 'none'>, Song> = {
  // 進行は I△7–vi7–ii7–V7 系のシティポップ風（オリジナル）
  title: { bpm: 92, key: 0, swing: 0.12, arp: true, drums: 1, chords: [[65, 69, 72, 76], [62, 65, 69, 72], [64, 67, 71, 74], [60, 64, 67, 71]], bass: [41, 38, 40, 36],
    lead: [76, -1, 79, 77, 76, -1, 72, -1, 74, -1, 72, 69, 71, -1, -1, -1, 77, -1, 76, 74, 72, -1, 69, -1, 67, -1, 69, 71, 72, -1, -1, -1] },
  morning: { bpm: 118, key: 2, swing: 0.08, arp: true, drums: 2, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [62, 65, 69, 72], [55, 59, 62, 65]], bass: [36, 33, 38, 31] },
  sunset: { bpm: 108, key: -2, swing: 0.14, arp: true, drums: 2, chords: [[62, 65, 69, 72], [60, 64, 67, 70], [58, 62, 65, 69], [57, 61, 64, 67]], bass: [38, 36, 34, 33] },
  night: { bpm: 124, key: -3, swing: 0.05, arp: true, drums: 3, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65], [52, 56, 59, 62]], bass: [33, 29, 31, 28] },
  result: { bpm: 100, key: 0, swing: 0.1, arp: false, drums: 1, chords: [[65, 69, 72, 76], [64, 67, 71, 74], [62, 65, 69, 72], [67, 71, 74, 77]], bass: [41, 40, 38, 43] },
};

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode; private music!: GainNode; private sfx!: GainNode; private amb!: GainNode;
  private rumble?: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode };
  private noise!: AudioBuffer;
  private song: SongId = 'none';
  private step = 0; private nextTime = 0; private timer: number | null = null;
  private lastJoint = 0;
  vol = { master: 0.8, music: 0.6, sfx: 0.8 };

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(this.master);
    this.music = ctx.createGain(); this.music.connect(comp);
    this.sfx = ctx.createGain(); this.sfx.connect(comp);
    this.amb = ctx.createGain(); this.amb.connect(comp);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.5 + last * 3; }
    this.applyVolume();
    if (this.song !== 'none') { const s = this.song; this.song = 'none'; this.playSong(s); }
  }
  setVolume(v: Partial<AudioEngine['vol']>) { Object.assign(this.vol, v); this.applyVolume(); }
  private applyVolume() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master;
    this.music.gain.value = this.vol.music * 0.5;
    this.sfx.gain.value = this.vol.sfx;
    this.amb.gain.value = this.vol.sfx * 0.9;
  }
  suspendAll(on: boolean) { if (!this.ctx) return; if (on) this.ctx.suspend(); else this.ctx.resume(); }

  private env(g: GainNode, t: number, a: number, peak: number, dcy: number) {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy);
  }
  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, out: AudioNode, t0 = 0, attack = 0.005) {
    const ctx = this.ctx!; const t = ctx.currentTime + t0;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); this.env(g, t, attack, vol, dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + attack + 0.05);
  }
  private noiseHit(dur: number, vol: number, freq: number, out: AudioNode, t0 = 0, type: BiquadFilterType = 'bandpass', q = 1) {
    const ctx = this.ctx!; const t = ctx.currentTime + t0;
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 1;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); this.env(g, t, 0.003, vol, dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  play(name: string, arg = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const o = this.sfx;
    switch (name) {
      case 'jump': this.tone('square', 330, 660, 0.12, 0.12, o); this.tone('sine', 660, 990, 0.1, 0.1, o); break;
      case 'double': this.tone('square', 520, 1040, 0.12, 0.1, o); this.tone('triangle', 780, 1560, 0.16, 0.12, o, 0.03); this.noiseHit(0.15, 0.08, 3000, o); break;
      case 'land': this.noiseHit(0.08, Math.min(0.35, 0.08 + arg * 0.015), 900, o, 0, 'lowpass'); this.tone('sine', 140, 70, 0.08, 0.15, o); break;
      case 'ticket': { const n = 84 + [0, 2, 4, 7, 9, 12, 14, 16][Math.min(7, arg)]; this.tone('triangle', NOTE(n), NOTE(n), 0.12, 0.13, o); this.tone('sine', NOTE(n + 12), NOTE(n + 12), 0.18, 0.06, o, 0.05); break; }
      case 'stamp': [72, 76, 79, 84, 88].forEach((n, i) => this.tone('triangle', NOTE(n), NOTE(n), 0.25, 0.14, o, i * 0.07)); this.noiseHit(0.5, 0.06, 6000, o, 0.1, 'highpass'); break;
      case 'miss': this.tone('sawtooth', 440, 110, 0.5, 0.12, o); this.tone('square', 220, 55, 0.6, 0.08, o, 0.05); break;
      case 'bonk': this.noiseHit(0.1, 0.25, 400, o); this.tone('square', 180, 90, 0.1, 0.1, o); break;
      case 'glide': this.noiseHit(0.25, 0.08, 1800, o, 0, 'bandpass', 0.6); break;
      case 'select': this.tone('triangle', 880, 880, 0.06, 0.1, o); this.tone('sine', 1320, 1320, 0.08, 0.05, o, 0.03); break;
      case 'move': this.tone('sine', 660, 660, 0.04, 0.05, o); break;
      case 'back': this.tone('triangle', 660, 440, 0.08, 0.1, o); break;
      case 'start': [67, 72, 76, 79].forEach((n, i) => this.tone('triangle', NOTE(n), NOTE(n), 0.2, 0.12, o, i * 0.06)); break;
      case 'chime': // 発車チャイム（オリジナルの3音）
        [[76, 0], [72, 0.32], [79, 0.64], [84, 0.96]].forEach(([n, t]) => { this.tone('sine', NOTE(n), NOTE(n), 0.9, 0.16, o, t, 0.01); this.tone('sine', NOTE(n + 12), NOTE(n + 12), 0.5, 0.04, o, t, 0.01); }); break;
      case 'clear': [72, 76, 79, 84, 79, 84, 88].forEach((n, i) => this.tone(i < 4 ? 'triangle' : 'square', NOTE(n), NOTE(n), i === 6 ? 0.8 : 0.16, 0.12, o, i * 0.1)); break;
      case 'rankS': [84, 88, 91, 96].forEach((n, i) => this.tone('triangle', NOTE(n), NOTE(n), 0.4, 0.13, o, i * 0.08)); break;
      case 'count': this.tone('sine', 880, 880, 0.12, 0.12, o); break;
      case 'go': this.tone('sine', 1320, 1320, 0.3, 0.14, o); break;
      case 'door': this.noiseHit(0.6, 0.08, 500, o, 0, 'lowpass'); this.tone('sine', 300, 200, 0.4, 0.05, o); break;
    }
  }

  /** 電車の走行音（速度 m/s と位置 s） */
  train(v: number, s: number, active: boolean) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    if (!this.rumble) {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 200;
      const gain = ctx.createGain(); gain.gain.value = 0;
      src.connect(filter); filter.connect(gain); gain.connect(this.amb); src.start();
      this.rumble = { src, gain, filter };
    }
    const k = active ? Math.min(1, v / 9) : 0;
    this.rumble.gain.gain.setTargetAtTime(0.03 + k * 0.22, ctx.currentTime, 0.2);
    this.rumble.filter.frequency.setTargetAtTime(160 + k * 380, ctx.currentTime, 0.2);
    // レールの継ぎ目（25m ごと、台車2つ分で「タタン・タタン」）
    const joint = Math.floor(s / 25);
    if (active && joint !== this.lastJoint && v > 1) {
      this.lastJoint = joint;
      const gap = 2.2 / Math.max(v, 1);
      const bogie = 13.8 / Math.max(v, 1);
      for (const t0 of [0, gap, bogie, bogie + gap]) if (t0 < 3) this.noiseHit(0.05, 0.05 + k * 0.08, 1200, this.amb, t0, 'bandpass', 2);
    } else if (!active) this.lastJoint = joint;
  }

  playSong(id: SongId) {
    if (this.song === id) return;
    this.song = id;
    if (!this.ctx) return;
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    if (id === 'none') return;
    this.step = 0; this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  private schedule() {
    const ctx = this.ctx; if (!ctx || this.song === 'none') return;
    const song = SONGS[this.song as Exclude<SongId, 'none'>];
    const s16 = 60 / song.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.12) {
      const st = this.step, bar = Math.floor(st / 16) % song.chords.length, pos = st % 16;
      const swing = pos % 2 === 1 ? s16 * song.swing : 0;
      const t = this.nextTime + swing;
      const chord = song.chords[bar].map(n => n + song.key);
      const out = this.music;
      const at = t - ctx.currentTime;
      if (at >= 0) {
        if (pos === 0 || pos === 10) chord.forEach(n => this.ep(NOTE(n), at, s16 * (pos === 0 ? 6 : 5), 0.05));
        if (pos % 4 === 0 || pos === 14) this.bassNote(NOTE(song.bass[bar] + song.key + (pos === 14 ? 7 : 0)), at, s16 * 2.5);
        if (song.arp && pos % 2 === 0) { const n = chord[(pos / 2) % chord.length] + 12; this.tone('triangle', NOTE(n), NOTE(n), s16 * 1.2, 0.025, out, at); }
        if (song.lead) { const ln = song.lead[(st % (song.lead.length * 2)) >> 1]; if (pos % 2 === 0 && ln > 0) this.tone('sine', NOTE(ln + song.key), NOTE(ln + song.key), s16 * 1.8, 0.05, out, at, 0.02); }
        if (song.drums >= 1) {
          if (pos === 0 || pos === 8 || (song.drums >= 2 && pos === 11)) this.kick(at);
          if (song.drums >= 2 && (pos === 4 || pos === 12)) this.noiseHit(0.12, 0.08, 1800, out, at, 'bandpass', 0.8);
          if (pos % 2 === 0 || song.drums >= 3) this.noiseHit(0.03, pos % 4 === 2 ? 0.035 : 0.02, 8000, out, at, 'highpass');
        }
      }
      this.nextTime += s16; this.step++;
    }
  }
  private ep(f: number, t0: number, dur: number, vol: number) {
    this.tone('sine', f, f, dur, vol, this.music, t0, 0.01);
    this.tone('sine', f * 2.001, f * 2.001, dur * 0.4, vol * 0.3, this.music, t0, 0.005);
  }
  private bassNote(f: number, t0: number, dur: number) { this.tone('triangle', f, f, dur, 0.12, this.music, t0, 0.01); }
  private kick(t0: number) { this.tone('sine', 120, 45, 0.18, 0.22, this.music, t0, 0.002); }
}

export const audio = new AudioEngine();
