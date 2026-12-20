// セーブデータと設定（localStorage。使えない環境ではメモリ上に保持）
export type Lang = 'ja' | 'en';
export interface Settings {
  master: number; music: number; sfx: number;
  quality: 'low' | 'medium' | 'high';
  lang: Lang;
  reducedMotion: boolean;
  showFps: boolean;
  hints: boolean;
  assistCheckpoints: boolean;
  assistSpeed: 1 | 0.85 | 0.7;
  buttonSide: 'anywhere' | 'right' | 'left';
}
export interface StageRecord { cleared: boolean; bestTickets: number; stamps: boolean[]; bestRank: string; clears: number; misses: number; plays: number }
export interface SaveData { version: 1; settings: Settings; stages: Record<string, StageRecord>; character: string; firstRun: boolean; totalTickets: number }

const KEY = 'windowrun.save.v1';
const defaultSettings = (): Settings => ({
  master: 0.8, music: 0.55, sfx: 0.8, quality: detectQuality(), lang: navigator.language?.startsWith('ja') ? 'ja' : (navigator.language ? 'en' : 'ja'),
  reducedMotion: matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, showFps: false, hints: true,
  assistCheckpoints: false, assistSpeed: 1, buttonSide: 'anywhere',
});
function detectQuality(): Settings['quality'] {
  const mobile = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  return mobile ? 'medium' : 'high';
}
let memory: string | null = null;
function read(): string | null { try { return localStorage.getItem(KEY); } catch { return memory; } }
function write(s: string) { try { localStorage.setItem(KEY, s); } catch { memory = s; } }

export const save: SaveData = (() => {
  const base: SaveData = { version: 1, settings: defaultSettings(), stages: {}, character: 'hakobi', firstRun: true, totalTickets: 0 };
  try {
    const raw = read();
    if (raw) { const d = JSON.parse(raw); return { ...base, ...d, settings: { ...base.settings, ...d.settings } }; }
  } catch { /* 壊れたデータは無視 */ }
  return base;
})();
export function persist() { write(JSON.stringify(save)); }
export function record(id: string): StageRecord {
  return save.stages[id] ??= { cleared: false, bestTickets: 0, stamps: [false, false, false], bestRank: '', clears: 0, misses: 0, plays: 0 };
}
export function resetSave() {
  const s = save.settings;
  save.stages = {}; save.firstRun = true; save.totalTickets = 0; save.settings = { ...defaultSettings(), lang: s.lang };
  persist();
}
