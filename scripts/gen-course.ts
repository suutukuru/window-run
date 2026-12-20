// コース生成スクリプト。src/stages/*.json を出力する（手での微調整も可能なJSON）。
// 使い方: npx tsx scripts/gen-course.ts
import { writeFileSync } from 'node:fs';
import feelJson from '../src/config/feel.json' with { type: 'json' };
import type { BuildingData, Feel, ItemData, PlatformData, SignData, StageData, MarkerData, SpanData } from '../src/core/types';
import { speedAt } from '../src/core/train';

const feel = feelJson as unknown as Feel;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface StageDef {
  id: string; from: string; to: string; length: number; seed: number;
  timeOfDay: StageData['timeOfDay']; d0: number; d1: number;
  weights: Record<string, number>;
  skyline: StageData['skyline'];
}

const DEFS: StageDef[] = [
  { id: 'osaka-fukushima', from: 'osaka', to: 'fukushima', length: 1000, seed: 1101, timeOfDay: 'morning', d0: 0.1, d1: 0.5,
    weights: { chasm: 1.6, roofs: 4, stairs: 2, drop: 1.2, vents: 2, signs: 1.6, ledges: 1.4, walkway: 1.2, hidden: 0.9, mover: 0.6, tanks: 1 },
    skyline: { cluster: 1, clusterX: 60, clusterHeight: 170 } },
  { id: 'fukushima-noda', from: 'fukushima', to: 'noda', length: 800, seed: 2203, timeOfDay: 'sunset', d0: 0.3, d1: 0.65,
    weights: { chasm: 2, roofs: 3, stairs: 2, drop: 1.2, vents: 2, signs: 2, ledges: 2, walkway: 1.4, hidden: 1, mover: 1, tanks: 1.2 },
    skyline: { cluster: 1, clusterX: -150, clusterHeight: 140 } },
  { id: 'noda-nishikujo', from: 'noda', to: 'nishikujo', length: 1100, seed: 3307, timeOfDay: 'night', d0: 0.4, d1: 0.85,
    weights: { chasm: 2.4, roofs: 3, stairs: 2, drop: 1, vents: 2, signs: 2.2, ledges: 2.2, walkway: 1.4, hidden: 1.1, mover: 1.2, tanks: 1.2 },
    skyline: { cluster: 0, clusterX: 0, clusterHeight: 90 } },
];

const G = feel.gravity, VJ = feel.jumpVelocity, VDJ = feel.doubleJumpVelocity, HW = feel.player.halfWidth;
const H1 = VJ * VJ / (2 * G), H2 = VDJ * VDJ / (2 * G);
function tSingle(dy: number) { if (dy > H1 * 0.92) return 0; return (VJ + Math.sqrt(VJ * VJ - 2 * G * dy)) / G; }
function tDouble(dy: number) { const t1 = VJ / G; const r = VDJ * VDJ - 2 * G * (dy - H1); if (r < 0) return 0; return t1 + (VDJ + Math.sqrt(r)) / G; }

function generate(def: StageDef): StageData {
  const R = rng(def.seed);
  const rr = (a: number, b: number) => a + (b - a) * R();
  const ri = (a: number, b: number) => Math.floor(rr(a, b + 1));
  const pick = <T,>(arr: T[]) => arr[Math.floor(R() * arr.length)];
  const L = def.length;
  const trainSpec = { ...feel.train };
  const v = (x: number) => Math.max(2.5, speedAt(trainSpec, L, x));
  const diff = (x: number) => def.d0 + (def.d1 - def.d0) * Math.min(1, Math.max(0, x / L));

  const platforms: PlatformData[] = [];
  const buildings: BuildingData[] = [];
  const items: ItemData[] = [];
  const hidden: SpanData[] = [];
  const signs: SignData[] = [];
  const markers: MarkerData[] = [];
  const checkpoints: number[] = [];
  const rail: [number, number][] = [[-200, -17]];
  let railBase = -17;
  const railAt = (x: number) => {
    // 生成中は直近の制御点で近似
    let z = rail[0][1];
    for (const [rx, rz] of rail) if (rx <= x) z = rz;
    return z;
  };

  const addRoof = (x0: number, x1: number, y: number, opts: Partial<BuildingData> = {}) => {
    platforms.push({ type: 'roof', x0, x1, y, solid: true, bottom: 0, style: ri(0, 7) });
    const zr = Math.max(railAt(x0), railAt(x1));
    const zmin = Math.min(railAt(x0), railAt(x1));
    const b: BuildingData = { x0, x1, z0: zmin - rr(7, 14), z1: zr + 1.5, h: y, style: ri(0, 11), occlude: 'fade',
      kind: y > 16 ? 'office' : pick(['apartment', 'office', 'shop', 'apartment']), ...opts };
    buildings.push(b);
    // 正面の看板（飾り）
    if (y > 7 && x1 - x0 > 6 && R() < 0.55) {
      const w = rr(1.0, 1.4), hh = rr(3, Math.min(6, y - 3.5));
      signs.push({ x: rr(x0 + 1.5, x1 - 1.5), y: rr(2.5, y - hh - 0.6) + hh / 2, z: b.z1 + 0.35, w, h: hh, tex: ri(0, 15), facing: 'side' });
    }
    return b;
  };

  const ticketLine = (x0: number, x1: number, y: number, step = 2.4) => {
    for (let x = x0; x <= x1; x += step) items.push({ type: 'ticket', x, y: y + 1.0 });
  };
  const ticketArc = (xTake: number, y0: number, dbl = false) => {
    const vv = v(xTake);
    const pts: [number, number][] = [];
    if (!dbl) {
      const T = tSingle(0) * 0.9;
      for (const f of [0.25, 0.5, 0.75]) { const t = T * f; pts.push([xTake + vv * t, y0 + VJ * t - G * t * t / 2 + 0.7]); }
    } else {
      const t1 = VJ / G;
      for (const t of [t1 * 0.6, t1 + 0.12, t1 + 0.3, t1 + 0.5]) {
        let y: number;
        if (t <= t1) y = y0 + VJ * t - G * t * t / 2; else { const u = t - t1; y = y0 + H1 + VDJ * u - G * u * u / 2; }
        pts.push([xTake + vv * t, y + 0.7]);
      }
    }
    for (const [x, y] of pts) items.push({ type: 'ticket', x, y });
  };

  // ギャップ幅の上限（難易度・速度・高低差から）
  const maxGap = (x: number, dy: number, dbl: boolean) => {
    const d = diff(x), vv = v(x);
    const T = dbl ? tDouble(dy) : tSingle(dy);
    const f = dbl ? 0.5 + 0.3 * d : 0.45 + 0.3 * d;
    return Math.max(0, vv * T * f);
  };

  // ---- 発車駅 ----
  const Y0 = 8;
  platforms.push({ type: 'station', x0: -90, x1: 40, y: Y0, solid: true, bottom: 0 });
  buildings.push({ x0: -90, x1: 40, z0: -26, z1: -15.4, h: Y0, style: 0, occlude: 'none', kind: 'station' });
  buildings.push({ x0: -60, x1: 6, z0: -40, z1: -27, h: 22, style: 3, occlude: 'none', kind: 'office' });
  buildings.push({ x0: 12, x1: 60, z0: -42, z1: -28, h: 15, style: 7, occlude: 'none', kind: 'shop' });
  ticketLine(14, 36, Y0, 3);
  let cx = 40, cy = Y0;

  const clampY = (y: number) => Math.max(4.5, Math.min(15.5, y));

  const sections: Record<string, () => void> = {
    roofs: () => {
      const n = ri(2, 4);
      for (let i = 0; i < n; i++) {
        const d = diff(cx);
        const dy = clampY(cy + rr(-2.2, 1.3)) - cy;
        const ny = cy + dy;
        const g = Math.max(1.8, rr(0.45, 1) * maxGap(cx, dy, false));
        const x0 = cx + g, w = rr(14 - 6 * d, 22 - 8 * d);
        if (R() < 0.6) ticketArc(cx - 0.4, cy);
        addRoof(x0, x0 + w, ny);
        if (R() < 0.35) ticketLine(x0 + 3, x0 + w - 3, ny, 2.6);
        cx = x0 + w; cy = ny;
      }
    },
    stairs: () => {
      const n = ri(2, 4);
      const goUp = cy < 14 || R() < 0.4;
      for (let i = 0; i < n; i++) {
        const dy = goUp ? rr(1.0, 1.7) : -rr(1.5, 3);
        const ny = clampY(cy + dy);
        const adjacent = R() < 0.55;
        const g = adjacent ? 0 : Math.max(1.5, rr(0.3, 0.75) * maxGap(cx, ny - cy, false));
        const x0 = cx + g, w = rr(7, 11);
        addRoof(x0, x0 + w, ny);
        items.push({ type: 'ticket', x: x0 + w * 0.5, y: ny + 1 });
        cx = x0 + w; cy = ny;
      }
    },
    drop: () => {
      const ny = clampY(cy - rr(4, 8));
      if (ny >= cy - 2) { sections.roofs(); return; }
      const g = rr(2.5, 5);
      const x0 = cx + g, w = rr(14, 22);
      addRoof(x0, x0 + w, ny);
      ticketLine(cx + 1, cx + g - 0.5, cy - 0.5, 1.5);
      cx = x0 + w; cy = ny;
    },
    vents: () => {
      const g = Math.max(1.8, rr(0.3, 0.8) * maxGap(cx, 0, false));
      const ny = clampY(cy + rr(-1.5, 1));
      const w = rr(30, 44);
      const x0 = cx + g;
      addRoof(x0, x0 + w, ny, { plain: true });
      let vx = x0 + rr(7, 10);
      while (vx < x0 + w - 7) {
        const vw = rr(1.4, 2.6), vh = rr(0.9, Math.min(1.5, 1.0 + diff(vx) * 0.8));
        platforms.push({ type: 'vent', x0: vx, x1: vx + vw, y: ny + vh, solid: true, bottom: ny, style: ri(0, 3) });
        items.push({ type: 'ticket', x: vx + vw / 2, y: ny + vh + 1.6 });
        vx += vw + rr(7, 11);
      }
      cx = x0 + w; cy = ny;
    },
    signs: () => {
      const n = ri(3, 5);
      let y = clampY(cy + rr(-1, 1));
      for (let i = 0; i < n; i++) {
        const ny = clampY(y + rr(-1.2, 1.2));
        const g = Math.max(2.2, rr(0.5, 0.95) * maxGap(cx, ny - cy, false));
        const w = rr(3.2, 5.5);
        const x0 = cx + g;
        platforms.push({ type: 'sign', x0, x1: x0 + w, y: ny, solid: false, bottom: ny - rr(2.2, 3), style: ri(0, 15) });
        if (R() < 0.7) ticketArc(cx - 0.3, cy);
        cx = x0 + w; cy = ny; y = ny;
      }
      // 着地用の屋上
      const ny = clampY(cy + rr(-1.5, 0.8));
      const g = Math.max(2, rr(0.4, 0.8) * maxGap(cx, ny - cy, false));
      addRoof(cx + g, cx + g + rr(12, 18), ny);
      cx = platforms[platforms.length - 1].x1; cy = ny;
    },
    ledges: () => {
      // マンションの中層階のベランダを渡る
      const g = Math.max(2, rr(0.4, 0.8) * maxGap(cx, 0, false));
      const a = cx + g;
      const n = ri(3, 5);
      let lx = a, ly = clampY(cy + rr(-1.5, 1));
      const startY = ly;
      const ledgeList: PlatformData[] = [];
      for (let i = 0; i < n; i++) {
        const w = rr(4.5, 7.5);
        ledgeList.push({ type: 'ledge', x0: lx, x1: lx + w, y: ly, solid: false, bottom: ly - 0.35, style: i });
        const ny = clampY(ly + rr(-1.6, 1.6));
        const lg = Math.max(2, rr(0.45, 0.85) * maxGap(lx + w, ny - ly, false));
        if (R() < 0.6) items.push({ type: 'ticket', x: lx + w / 2, y: ly + 1 });
        lx = lx + w + lg; ly = ny;
      }
      const last = ledgeList[ledgeList.length - 1];
      const top = Math.max(...ledgeList.map(l => l.y)) + rr(3.5, 6);
      const zr = railAt(a);
      buildings.push({ x0: a - 3, x1: last.x1 + 3, z0: zr - rr(12, 16), z1: zr - 0.9, h: top, style: ri(0, 11), occlude: 'none', kind: 'apartment' });
      platforms.push(...ledgeList);
      if (startY > 0) { /* noop */ }
      cx = last.x1; cy = last.y;
      // 次の屋上
      const ny = clampY(cy + rr(-2, 0.5));
      const g2 = Math.max(2, rr(0.4, 0.8) * maxGap(cx, ny - cy, false));
      addRoof(cx + g2, cx + g2 + rr(10, 16), ny);
      cx = platforms[platforms.length - 1].x1; cy = ny;
    },
    walkway: () => {
      const ny = clampY(cy + rr(-1, 1));
      const g = Math.max(1.8, rr(0.4, 0.8) * maxGap(cx, ny - cy, false));
      const wA = rr(7, 10), span = rr(12, 20), wB = rr(8, 12);
      const a0 = cx + g;
      addRoof(a0, a0 + wA, ny, { kind: 'office' });
      platforms.push({ type: 'walkway', x0: a0 + wA, x1: a0 + wA + span, y: ny, solid: false, bottom: ny - 3, style: 0 });
      ticketLine(a0 + wA + 1, a0 + wA + span - 1, ny, 2.2);
      addRoof(a0 + wA + span, a0 + wA + span + wB, ny, { kind: 'office' });
      cx = a0 + wA + span + wB; cy = ny;
    },
    hidden: () => {
      // 建物の陰を駆け抜ける（2〜3秒）。ジャンプ判断は置かない
      const ny = clampY(cy + rr(-1, 0.6));
      const g = Math.max(1.8, rr(0.3, 0.6) * maxGap(cx, ny - cy, false));
      const x0 = cx + g;
      const vv = v(x0 + 20);
      const hideLen = Math.min(30, Math.max(16, vv * rr(2.0, 2.8)));
      const lead = 12, tail = 12;
      const x1 = x0 + lead + hideLen + tail;
      const zBack = railBase - 13;
      rail.push([x0 + 2, railBase], [x0 + lead - 1, zBack], [x0 + lead + hideLen + 1, zBack], [x1 - 2, railBase]);
      platforms.push({ type: 'roof', x0, x1, y: ny, solid: true, bottom: 0, style: 1 });
      buildings.push({ x0, x1, z0: zBack - 9, z1: railBase + 1.5, h: ny, style: ri(0, 11), occlude: 'none', kind: 'shop', plain: true });
      // 手前の遮る建物（透過しない）
      const oz1 = railBase + 0.5, oz0 = zBack + 3;
      buildings.push({ x0: x0 + lead - 2, x1: x0 + lead + hideLen + 2, z0: oz0, z1: oz1, h: ny + rr(7, 11), style: ri(0, 11), occlude: 'hide', kind: 'office', plain: true });
      hidden.push({ x0: x0 + lead, x1: x0 + lead + hideLen });
      markers.push({ type: 'exit', x: x0 + lead + hideLen + 3, y: ny + 2.2, z: railBase });
      ticketLine(x0 + lead + 2, x0 + lead + hideLen - 2, ny, 2.0);
      cx = x1; cy = ny;
    },
    mover: () => {
      // 窓拭きゴンドラ（演出用に上下に動く足場）
      const ny = clampY(cy + rr(-0.5, 0.5));
      const g1 = Math.max(2.4, rr(0.6, 0.85) * maxGap(cx, 0, false));
      const w = 3.2;
      const x0 = cx + g1;
      const vv = v(x0);
      // 到着時刻を概算して、到着時に中央付近にいる位相にする
      let tArr = 0; { let s = 0, vt = 0; while (s < x0) { vt = Math.min(trainSpec.vmax, vt + trainSpec.accel / 60); vt = Math.min(vt, speedAt(trainSpec, L, s) + 0.01); s += Math.max(vt, 0.5) / 60; tArr += 1 / 60; } }
      const period = rr(2.6, 3.6);
      const phase = -((tArr) / period) * Math.PI * 2;
      platforms.push({ type: 'mover', x0, x1: x0 + w, y: ny + 0.6, solid: false, bottom: ny, move: { amp: 0.9, period, phase }, style: 0 });
      // 両側の高い建物（ゴンドラを吊る）
      const zr = railAt(x0);
      buildings.push({ x0: x0 - 6, x1: x0 + w + 6, z0: zr - 14, z1: zr - 1.2, h: ny + rr(10, 16), style: ri(0, 11), occlude: 'none', kind: 'office' });
      items.push({ type: 'ticket', x: x0 + w / 2, y: ny + 2.2 });
      cx = x0 + w; cy = ny + 0.6;
      const ny2 = clampY(cy + rr(-1.5, 0.5));
      const g2 = Math.max(2.4, rr(0.6, 0.85) * maxGap(cx, ny2 - cy, false));
      addRoof(cx + g2, cx + g2 + rr(12, 16), ny2);
      cx = platforms[platforms.length - 1].x1; cy = ny2;
      void vv;
    },
    chasm: () => {
      // 2段ジャンプが必要な大きな隙間（大通りをまたぐ）
      const ny = clampY(cy + rr(-1.5, 0.5));
      const single = maxGap(cx, ny - cy, false) / (0.45 + 0.3 * diff(cx));
      const g = Math.max(single * 1.05, rr(0.75, 0.95) * maxGap(cx, ny - cy, true));
      ticketArc(cx - 0.4, cy, true);
      addRoof(cx + g, cx + g + rr(14, 20), ny);
      cx = platforms[platforms.length - 1].x1; cy = ny;
    },
    tanks: () => {
      // 低い屋上の給水塔を足場に、高い屋上へ
      const low = clampY(cy - rr(2, 4));
      const g = Math.max(2, rr(0.4, 0.7) * maxGap(cx, low - cy, false));
      const x0 = cx + g, w = rr(18, 26);
      addRoof(x0, x0 + w, low, { plain: true });
      const tx = x0 + w * 0.55, tw = 2.6, th = rr(1.6, 1.9);
      platforms.push({ type: 'tank', x0: tx, x1: tx + tw, y: low + th, solid: true, bottom: low, style: 0 });
      cx = x0 + w; cy = low;
      const high = clampY(low + rr(2.8, Math.min(3.4, H1 + H2 - 0.6)));
      const g2 = Math.max(1.5, rr(0.3, 0.55) * maxGap(cx, high - cy, true));
      addRoof(cx + g2, cx + g2 + rr(12, 18), high);
      ticketArc(cx - 0.5, cy, true);
      cx = platforms[platforms.length - 1].x1; cy = high;
    },
  };

  // 最初は易しいセクション
  const seq: string[] = ['roofs', 'stairs'];
  let lastKind = '';
  let stampCount = 0;
  const stampAt = [0.28, 0.55, 0.8];
  while (cx < L - 90) {
    let kind: string;
    if (seq.length) kind = seq.shift()!;
    else {
      const entries = Object.entries(def.weights).filter(([k]) => k !== lastKind);
      const total = entries.reduce((a, [, w]) => a + w, 0);
      let r = R() * total; kind = entries[0][0];
      for (const [k, w] of entries) { r -= w; if (r <= 0) { kind = k; break; } }
      if (cx < 140 && (kind === 'hidden' || kind === 'mover')) kind = 'roofs';
      if (hidden.length === 0 && cx / L > 0.38) kind = 'hidden';
      if (hidden.length === 1 && cx / L > 0.75 && def.length > 900 && lastKind !== 'hidden' && R() < 0.5) kind = 'hidden';
    }
    lastKind = kind;
    // 奥行きの変化
    if (kind !== 'hidden' && R() < 0.35) {
      const nz = Math.round(rr(-19, -15.5) * 10) / 10;
      rail.push([cx + 1, railBase], [cx + 6, nz]);
      railBase = nz;
    }
    const before = platforms.length;
    sections[kind]();
    // 中間地点
    const prog = cx / L;
    if ((checkpoints.length === 0 && prog > 0.33) || (checkpoints.length === 1 && prog > 0.66)) {
      const last = platforms[platforms.length - 1];
      if (last.type === 'roof' && last.x1 - last.x0 >= 10) checkpoints.push(Math.round(last.x0 + 3));
    }
    // 駅スタンプ（ダブルジャンプの頂点付近に置く）
    if (stampCount < 3 && prog > stampAt[stampCount]) {
      for (let i = before; i < platforms.length; i++) {
        const p = platforms[i];
        if (p.type === 'roof' && p.x1 - p.x0 > 12 && (p.solid)) {
          items.push({ type: 'stamp', x: p.x0 + (p.x1 - p.x0) * 0.6, y: p.y + H1 + H2 * 0.75 });
          stampCount++; break;
        }
      }
    }
  }

  // ---- 到着駅 ----
  const Yend = 8;
  {
    const dy = Yend - cy;
    let gx = cx;
    if (dy > 1.4) {
      // 段差を登るための中継
      const g = 2.5; addRoof(cx + g, cx + g + 10, cy + Math.min(1.5, dy - 0.2)); cx += g + 10; cy = platforms[platforms.length - 1].y;
      gx = cx;
    }
    const g = Math.max(1.6, Math.min(3, maxGap(cx, Yend - cy, false) * 0.5));
    platforms.push({ type: 'station', x0: gx + g, x1: L + 120, y: Yend, solid: true, bottom: 0 });
    buildings.push({ x0: gx + g, x1: L + 120, z0: -36, z1: railBase + 1.5, h: Yend, style: 0, occlude: 'none', kind: 'station', plain: true });
    ticketLine(gx + g + 3, L - 6, Yend, 3);
  }
  rail.push([L + 200, railBase]);
  rail.sort((a, b) => a[0] - b[0]);

  // 小数を丸めてJSONを読みやすく
  const r2 = (n: number) => Math.round(n * 100) / 100;
  for (const p of platforms) { p.x0 = r2(p.x0); p.x1 = r2(p.x1); p.y = r2(p.y); if (p.bottom !== undefined) p.bottom = r2(p.bottom); if (p.move) { p.move.period = r2(p.move.period); p.move.phase = r2(p.move.phase); } }
  for (const b of buildings) { b.x0 = r2(b.x0); b.x1 = r2(b.x1); b.z0 = r2(b.z0); b.z1 = r2(b.z1); b.h = r2(b.h); }
  for (const it of items) { it.x = r2(it.x); it.y = r2(it.y); }
  for (const s of signs) { s.x = r2(s.x); s.y = r2(s.y); s.z = r2(s.z); s.w = r2(s.w); s.h = r2(s.h); }
  for (const h of hidden) { h.x0 = r2(h.x0); h.x1 = r2(h.x1); }
  for (const m of markers) { m.x = r2(m.x); m.y = r2(m.y); }
  const railR = rail.map(([x, z]) => [r2(x), r2(z)] as [number, number]);

  return {
    id: def.id, version: 1, from: def.from, to: def.to, side: 'left', length: L, timeOfDay: def.timeOfDay,
    seed: def.seed, difficulty: r2((def.d0 + def.d1) / 2), train: trainSpec, rail: railR, platforms, buildings,
    items, hidden, checkpoints, signs, markers, branches: [], skyline: def.skyline,
  };
}

for (const def of DEFS) {
  const st = generate(def);
  writeFileSync(new URL(`../src/stages/${def.id}.json`, import.meta.url), JSON.stringify(st, null, 1));
  console.log(def.id, 'platforms', st.platforms.length, 'items', st.items.length, 'stamps', st.items.filter(i => i.type === 'stamp').length, 'hidden', st.hidden.length, 'cp', st.checkpoints);
}
