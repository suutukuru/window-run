// 万博会場の抽出データ（private/expo/features.json）から、ステージJSONと表示用メッシュを作る。
// 使い方: npx tsx scripts/expo/build-stage.ts   （出力は private/expo/ ＝ 公開リポジトリには入れない）
import { readFileSync, writeFileSync } from 'node:fs';
import feelJson from '../../src/config/feel.json' with { type: 'json' };
import type { Feel, PlatformData, StageData, ItemData } from '../../src/core/types';
import { buildCourse, newPlayer, stepPlayer } from '../../src/core/physics';
import { TrainState } from '../../src/core/train';
import { Autopilot } from '../../src/core/autopilot';

const feel = feelJson as unknown as Feel;
const DIR = new URL('../../private/expo/', import.meta.url);
type Feat = { name: string; kind: 'bldg' | 'ring'; pos: number[]; min: number[]; max: number[] };
const src = JSON.parse(readFileSync(new URL('features.json', DIR), 'utf8')) as { meta: Record<string, unknown>; features: Feat[] };
const F = src.features;
console.log('features', F.length, 'tris', src.meta.tris);

// ---- 高さマップ（0.5m）----
const CELL = 0.5;
let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
for (const f of F) { minX = Math.min(minX, f.min[0]); minZ = Math.min(minZ, f.min[2]); maxX = Math.max(maxX, f.max[0]); maxZ = Math.max(maxZ, f.max[2]); }
const W = Math.ceil((maxX - minX) / CELL) + 1, H = Math.ceil((maxZ - minZ) / CELL) + 1;
const hm = new Float32Array(W * H), owner = new Int32Array(W * H).fill(-1);
F.forEach((f, fi) => {
  const p = f.pos;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i], ay = p[i + 1], az = p[i + 2], bx = p[i + 3], by = p[i + 4], bz = p[i + 5], cx = p[i + 6], cy = p[i + 7], cz = p[i + 8];
    // 上向きの面だけ（壁は除外）
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz); if (nl < 1e-9 || Math.abs(ny) / nl < 0.3) continue;
    const x0 = Math.floor((Math.min(ax, bx, cx) - minX) / CELL), x1 = Math.ceil((Math.max(ax, bx, cx) - minX) / CELL);
    const z0 = Math.floor((Math.min(az, bz, cz) - minZ) / CELL), z1 = Math.ceil((Math.max(az, bz, cz) - minZ) / CELL);
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(den) < 1e-12) continue;
    for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
      const X = minX + gx * CELL, Z = minZ + gz * CELL;
      const l1 = ((bz - cz) * (X - cx) + (cx - bx) * (Z - cz)) / den, l2 = ((cz - az) * (X - cx) + (ax - cx) * (Z - cz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      const y = l1 * ay + l2 * by + l3 * cy, k = gz * W + gx;
      if (y > hm[k]) { hm[k] = y; owner[k] = fi; }
    }
  }
});
const hAt = (x: number, z: number) => { const gx = Math.round((x - minX) / CELL), gz = Math.round((z - minZ) / CELL); if (gx < 0 || gz < 0 || gx >= W || gz >= H) return [0, -1]; const k = gz * W + gx; return [hm[k], owner[k]]; };

// ---- リングの半径 ----
const ringPts: number[] = [];
F.filter(f => f.kind === 'ring').forEach(f => { for (let i = 0; i < f.pos.length; i += 3) ringPts.push(Math.hypot(f.pos[i], f.pos[i + 2])); });
ringPts.sort((a, b) => a - b);
const rIn = ringPts[Math.floor(ringPts.length * 0.02)], rOut = ringPts[Math.floor(ringPts.length * 0.98)];
console.log('ring radius', rIn.toFixed(1), rOut.toFixed(1));

// ---- 横断線（弦）の選択 ----
const profile = (th: number, off: number) => {
  const dx = Math.cos(th), dz = Math.sin(th), nx = -dz, nz = dx;
  const half = Math.sqrt(Math.max(0, rOut * rOut - off * off)) + 4;
  const out: { t: number; h: number; o: number }[] = [];
  for (let t = -half; t <= half; t += 0.5) {
    let best = 0, bo = -1;
    for (const s of [-0.6, 0, 0.6]) { const [h, o] = hAt(t * dx + (off + s) * nx, t * dz + (off + s) * nz); if (h > best) { best = h; bo = o; } }
    out.push({ t, h: best, o: bo });
  }
  return { out, half, dx, dz, nx, nz };
};
let bestTh = 0, bestOff = 0, bestScore = -1;
for (let a = 0; a < 180; a += 3) for (const off of [-80, -40, 0, 40, 80]) {
  const th = a * Math.PI / 180; const { out } = profile(th, off);
  const inner = out.filter(s => Math.abs(s.t) < Math.sqrt(Math.max(1, rIn * rIn - off * off)) - 2);
  const cover = inner.filter(s => s.h > 3).length / Math.max(1, inner.length);
  const names = new Set(inner.filter(s => s.h > 3 && s.o >= 0).map(s => s.o)).size;
  let maxGap = 0, g = 0; for (const s of inner) { if (s.h > 3) g = 0; else { g += 0.5; maxGap = Math.max(maxGap, g); } }
  const score = cover * 100 + names * 3 - Math.max(0, maxGap - 25) * 1.5;
  if (score > bestScore) { bestScore = score; bestTh = th; bestOff = off; }
}
const P = profile(bestTh, bestOff);
console.log('chord', (bestTh * 180 / Math.PI).toFixed(0), 'deg off', bestOff, 'score', bestScore.toFixed(1));

// コース座標: x = t + half（0..L）, z = 法線方向オフセット - 17
const RAIL = -17;
const half = P.half;
const toGame = (wx: number, wy: number, wz: number) => {
  const rx = wx - bestOff * P.nx, rz = wz - bestOff * P.nz;
  return [rx * P.dx + rz * P.dz + half, wy, (rx * P.nx + rz * P.nz) + RAIL];
};

// ---- 足場：断面プロファイルから ----
const platforms: PlatformData[] = [];
const labels: { x0: number; x1: number; name: string }[] = [];
let cur: { x0: number; x1: number; y: number; o: number } | null = null;
const flush = () => { if (cur && cur.x1 - cur.x0 >= 0.9) platforms.push({ type: 'roof', x0: +cur.x0.toFixed(2), x1: +cur.x1.toFixed(2), y: +cur.y.toFixed(2), solid: true, bottom: 0, style: cur.o }); cur = null; };
for (const s of P.out) {
  const x = s.t + half;
  if (s.h < 2.5) { flush(); continue; }
  if (cur && Math.abs(s.h - cur.y) <= 0.4) { cur.x1 = x + 0.25; continue; }
  flush(); cur = { x0: x - 0.25, x1: x + 0.25, y: s.h, o: s.o };
}
flush();
// 名前ラベル（どの建物の上か）
for (const p of platforms) {
  const o = p.style ?? -1; const nm = o >= 0 ? F[o].name : '';
  const last = labels[labels.length - 1];
  if (last && last.name === nm && p.x0 - last.x1 < 6) last.x1 = p.x1; else if (nm) labels.push({ x0: p.x0, x1: p.x1, name: nm === '大阪万博関連施設' ? '' : nm });
}
const L0 = platforms[0].x0, L1 = platforms[platforms.length - 1].x1;
const L = Math.round(L1 - L0 - 8);
// 先頭が x=0 になるよう平行移動
const shift = -(L0 + 4);
for (const p of platforms) { p.x0 += shift; p.x1 += shift; }
for (const l of labels) { l.x0 += shift; l.x1 += shift; }
console.log('platforms', platforms.length, 'length', L);

// ---- 自動検証しながら補助足場（シャボン足場）を足す ----
const helpers: PlatformData[] = [];
const stage: StageData & Record<string, unknown> = {
  id: 'expo-ring', version: 1, from: 'expo-ring-w', to: 'expo-ring-e', side: 'left', length: L, timeOfDay: 'day', seed: 2025, difficulty: 0.45,
  train: { vmax: 8, accel: 1.4, decel: 1.5 }, rail: [[-500, RAIL], [L + 500, RAIL]], platforms: [], buildings: [], items: [], hidden: [], checkpoints: [],
  signs: [], markers: [], branches: [], skyline: { cluster: 0, clusterX: 0, clusterHeight: 0 },
};
const run = () => {
  stage.platforms = [...platforms, ...helpers].sort((a, b) => a.x0 - b.x0);
  const course = buildCourse(stage);
  const tr = new TrainState(stage.train, stage.length);
  const pl = newPlayer(0, stage.platforms.find(p => p.x0 <= 0 && p.x1 >= 0)?.y ?? platforms[0].y);
  const ap = new Autopilot(course, feel, false);
  const dt = 1 / 120; let t = 0, lastGround = { x: 0, y: pl.y };
  while (!tr.arrived && !pl.dead && t < 400) {
    tr.step(dt); stepPlayer(pl, ap.next(pl, tr, t), tr.s, t, dt, course, feel, false); t += dt;
    if (pl.grounded) lastGround = { x: pl.x, y: pl.y };
  }
  return { ok: tr.arrived && !pl.dead, pl, lastGround, t };
};
for (let it = 0; it < 300; it++) {
  const r = run();
  if (r.ok) { console.log('validated after', it, 'helpers, time', r.t.toFixed(1)); break; }
  // 失敗地点の先にある次の足場
  const x = r.lastGround.x, y = r.lastGround.y;
  const edge = stage.platforms.filter(p => p.x0 <= x + 0.5 && p.x1 >= x - 0.5).reduce((a, p) => Math.max(a, p.x1), x);
  const next = stage.platforms.filter(p => p.x0 > edge + 0.2).sort((a, b) => a.x0 - b.x0)[0];
  const wall = r.pl.dead === 'left_behind';
  let hx: number, hy: number;
  if (wall) {
    const w = stage.platforms.filter(p => p.solid && p.x0 > x && p.y > y + feel.player.stepHeight).sort((a, b) => a.x0 - b.x0)[0];
    hx = (w ? w.x0 : x + 6) - 4.5; hy = y + Math.min(1.9, ((w?.y ?? y + 2) - y) * 0.55);
  } else if (next) {
    const gap = next.x0 - edge;
    const dy = next.y - y;
    hx = edge + Math.min(gap * 0.5, 6) - 1.2; hy = dy > 1.5 ? y + Math.min(1.9, dy * 0.6) : Math.max(next.y, y) - (gap > 8 ? 0.5 : 0);
  } else break;
  hy = Math.max(3, hy);
  helpers.push({ type: 'bubble' as PlatformData['type'], x0: +hx.toFixed(2), x1: +(hx + 2.6).toFixed(2), y: +hy.toFixed(2), solid: false, bottom: hy - 0.5, style: 0 });
  if (it === 299) console.log('WARN: not validated');
}
console.log('helpers', helpers.length);

// ---- アイテム ----
const items: ItemData[] = [];
for (const p of stage.platforms) {
  const w = p.x1 - p.x0;
  if (p.type === 'bubble') items.push({ type: 'ticket', x: (p.x0 + p.x1) / 2, y: p.y + 1.6 });
  else if (w > 6) for (let x = p.x0 + 2; x < p.x1 - 1.5; x += 3.2) items.push({ type: 'ticket', x: +x.toFixed(2), y: p.y + 1 });
}
// 駅スタンプ：名前のある建物の上、2段ジャンプの頂点付近
const named = labels.filter(l => l.name && l.x1 - l.x0 > 10 && l.x0 > 40 && l.x1 < L - 40);
for (let k = 0; k < 3 && named.length; k++) {
  const l = named[Math.floor((k + 0.5) * named.length / 3)];
  const p = stage.platforms.filter(q => q.x0 < (l.x0 + l.x1) / 2 && q.x1 > (l.x0 + l.x1) / 2)[0];
  if (p) items.push({ type: 'stamp', x: +((l.x0 + l.x1) / 2).toFixed(2), y: +(p.y + 3.4).toFixed(2) });
}
stage.items = items;
(stage as Record<string, unknown>).labels = labels.map(l => ({ x0: +l.x0.toFixed(1), x1: +l.x1.toFixed(1), name: l.name })).filter(l => l.name);
(stage as Record<string, unknown>).camera = { height: Math.max(14, Math.round(Math.max(...platforms.map(p => p.y)) * 0.8)) };
(stage as Record<string, unknown>).realScene = true;
(stage as Record<string, unknown>).privateNote = '2025年大阪・関西万博 3D都市モデル（Project PLATEAU）国土交通省（非商用・個人利用）';

// ---- 表示用メッシュ（ゲーム座標・手前は断面で切る）----
const ring: number[] = [], bldg: number[] = [], bcol: number[] = [];
// パビリオンごとに色を変える（実際の外観色ではなく、見分けやすさ優先の架空配色）
const PAL = [[0.95, 0.62, 0.45], [0.47, 0.7, 0.86], [0.96, 0.82, 0.42], [0.55, 0.78, 0.6], [0.88, 0.58, 0.7], [0.66, 0.62, 0.86], [0.92, 0.9, 0.84], [0.5, 0.8, 0.8], [0.98, 0.7, 0.55], [0.75, 0.75, 0.72]];
F.forEach((f, fi) => {
  const p = f.pos;
  for (let i = 0; i < p.length; i += 9) {
    const a = toGame(p[i], p[i + 1], p[i + 2]), b = toGame(p[i + 3], p[i + 4], p[i + 5]), c = toGame(p[i + 6], p[i + 7], p[i + 8]);
    a[0] += shift; b[0] += shift; c[0] += shift;
    if (a[2] > RAIL + 2.5 && b[2] > RAIL + 2.5 && c[2] > RAIL + 2.5) continue; // 車窓側は切り取る
    if (a[2] < -520 && b[2] < -520 && c[2] < -520) continue;
    // 遠くの細かい三角形は見えないので間引く（容量削減）
    const far = RAIL - Math.max(a[2], b[2], c[2]);
    if (far > 40) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (area < Math.min(1.2, 0.002 * far * far / 10)) continue;
    }
    if (Math.max(a[1], b[1], c[1]) < 0.3) continue; // 地面に張り付いた面
    const dst = f.kind === 'ring' ? ring : bldg;
    dst.push(...a, ...b, ...c);
    if (f.kind !== 'ring') {
      // 屋根（上向き）は明るく、壁は少し暗く
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const up = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1);
      const base = PAL[(fi * 7) % PAL.length], k = up > 0.7 ? 1.0 : 0.82;
      const col = up > 0.7 ? base.map(v => Math.min(1, v * 0.55 + 0.45)) : base.map(v => v * k);
      for (let j = 0; j < 3; j++) bcol.push(...col);
    }
  }
});
const q = (arr: number[]) => { const i16 = new Int16Array(arr.length); for (let i = 0; i < arr.length; i++) i16[i] = Math.max(-32768, Math.min(32767, Math.round(arr[i] * 20))); return Buffer.from(i16.buffer).toString('base64'); };
const u8 = (arr: number[]) => Buffer.from(Uint8Array.from(arr.map(v => Math.round(v * 255)))).toString('base64');
// 1 頂点ごとの色は 3 頂点同じなので三角形単位に圧縮
const triCol: number[] = []; for (let i = 0; i < bcol.length; i += 9) triCol.push(bcol[i], bcol[i + 1], bcol[i + 2]);
const scene = { scale: 0.05, ring: q(ring), bldg: q(bldg), bldgTriColor: u8(triCol) };
writeFileSync(new URL('stage.json', DIR), JSON.stringify(stage));
writeFileSync(new URL('scene.json', DIR), JSON.stringify(scene));
console.log('ring tris', ring.length / 9, 'bldg tris', bldg.length / 9, 'scene MB', (JSON.stringify(scene).length / 1e6).toFixed(1));
