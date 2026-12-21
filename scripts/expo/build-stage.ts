// 万博会場の抽出データ（private/expo/features.json）から、ステージJSONと表示用メッシュを作る。
// 使い方: npx tsx scripts/expo/build-stage.ts   （出力は private/expo/ ＝ 公開リポジトリには入れない）
import { readFileSync, writeFileSync } from 'node:fs';
import feelJson from '../../src/config/feel.json' with { type: 'json' };
import type { Feel, PlatformData, StageData, ItemData } from '../../src/core/types';
import { buildCourse, clonePlayer, newPlayer, stepPlayer } from '../../src/core/physics';
import { TrainState } from '../../src/core/train';
import { Autopilot } from '../../src/core/autopilot';

// このステージだけ二段ジャンプを高く（実在の建物は段差が大きいため）
const STAGE_FEEL = { doubleJumpVelocity: 12.6 };
const feel = { ...(feelJson as unknown as Feel), ...STAGE_FEEL };
const DIR = new URL('../../private/expo/', import.meta.url);
type Feat = { name: string; kind: 'bldg' | 'ring'; pos: number[]; uv: number[]; img: number[]; min: number[]; max: number[] };
const src = JSON.parse(readFileSync(new URL('features.json', DIR), 'utf8')) as { meta: Record<string, unknown>; images: string[]; features: Feat[] };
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

// ---- 周回コース：リングの内側で、屋根がいちばん多く並ぶ半径を選ぶ ----
// キャラは半径 R の円を一周し、カメラは内側の円（R - 17）を回って外向き（リングの方）を見る
const RAIL = -17;
if (process.env.ANALYZE) {
  for (let R = 120; R <= rIn - 8; R += 10) {
    const n = Math.floor(2 * Math.PI * R / 2); let c0 = 0, c8 = 0, c14 = 0;
    for (let k = 0; k < n; k++) {
      const th = k * 2 / R; const c = Math.cos(th), sn = Math.sin(th);
      let b0 = false, b8 = false, b14 = false;
      for (let d = -14; d <= 14; d += 1) { const [h] = hAt((R + d) * c, (R + d) * sn); if (h > 3) { if (d === 0) b0 = true; if (Math.abs(d) <= 8) b8 = true; b14 = true; } }
      c0 += +b0; c8 += +b8; c14 += +b14;
    }
    console.log(R, (c0 / n).toFixed(2), (c8 / n).toFixed(2), (c14 / n).toFixed(2));
  }
  process.exit(0);
}
// 円から ±WANDER m までは道筋をずらして、屋根の上を通るようにする（動的計画法）
const WANDER = 8;
const planPath = (R: number) => {
  const n = Math.floor(2 * Math.PI * R); // 1m ごと
  const D = 2 * WANDER + 1;
  const roof = (k: number, d: number) => { const th = k / R; const [h] = hAt((R + d) * Math.cos(th), (R + d) * Math.sin(th)); return h > 3; };
  const cost = new Float32Array(n * D), from = new Int8Array(n * D);
  for (let k = 0; k < n; k++) for (let j = 0; j < D; j++) {
    const d = j - WANDER;
    const here = (roof(k, d) ? 0 : 1) + Math.abs(d) * 0.01;
    if (k === 0) { cost[j] = here; continue; }
    let best = Infinity, bj = 0;
    for (const dj of [-1, 0, 1]) { const q = j + dj; if (q < 0 || q >= D) continue; const c = cost[(k - 1) * D + q] + Math.abs(dj) * 0.15; if (c < best) { best = c; bj = dj; } }
    cost[k * D + j] = best + here; from[k * D + j] = bj;
  }
  let j = 0; for (let q = 1; q < D; q++) if (cost[(n - 1) * D + q] < cost[(n - 1) * D + j]) j = q;
  const ds = new Float32Array(n);
  for (let k = n - 1; k >= 0; k--) { ds[k] = j - WANDER; j += from[k * D + j]; }
  // なめらかに
  const sm = new Float32Array(n);
  for (let k = 0; k < n; k++) { let a = 0; for (let q = -3; q <= 3; q++) a += ds[(k + q + n) % n]; sm[k] = a / 7; }
  let cov = 0; for (let k = 0; k < n; k++) cov += +roof(k, Math.round(sm[k]));
  return { ds: sm, cov: cov / n };
};
let bestR = 0, bestScore = -1, bestDs = new Float32Array(0);
for (let R = 150; R <= 200; R += 5) {
  const { ds, cov } = planPath(R);
  const score = cov * 100 + R * 0.02;
  console.log('R', R, 'cover', cov.toFixed(2));
  if (score > bestScore) { bestScore = score; bestR = R; bestDs = ds; }
}
const R = bestR;
const dAtWorld = (t: number) => { const n = bestDs.length; const k = ((t % n) + n) % n; const k0 = Math.floor(k), f = k - k0; return bestDs[k0] * (1 - f) + bestDs[(k0 + 1) % n] * f; };
const circleProfile = (R: number, th0: number, t0: number, t1: number) => {
  const out: { t: number; h: number; o: number; d: number }[] = [];
  for (let t = t0; t <= t1; t += 0.5) {
    const th = th0 + t / R, c = Math.cos(th), sn = Math.sin(th);
    const d0 = dAtWorld(th * R);
    let best = 0, bo = -1;
    for (const d of [-0.6, 0, 0.6]) { const [h, o] = hAt((R + d0 + d) * c, (R + d0 + d) * sn); if (h > best) { best = h; bo = o; } }
    out.push({ t, h: best, o: bo, d: d0 });
  }
  return out;
};
// 出発点：いちばん長い屋根の始まり付近
let TH0 = 0;
{
  const out = circleProfile(R, 0, 0, 2 * Math.PI * R);
  let bestLen = 0, bestT = 0, st = -1;
  out.forEach((q, i) => { if (q.h > 3) { if (st < 0) st = i; const len = (i - st) * 0.5; if (len > bestLen) { bestLen = len; bestT = out[st].t; } } else st = -1; });
  TH0 = (bestT + 3) / R;
}
const L = Math.floor(2 * Math.PI * R);
console.log('circle R', R, 'score', bestScore.toFixed(1), 'length', L, 'theta0', TH0.toFixed(3));
const PROF = circleProfile(R, TH0, -6, L + 12);
// レール（奥行き）：円からのずれ d を z に。外向き（リング側）ほど奥
const railPts: [number, number][] = [];
for (let x = -500; x <= L + 500; x += 2) { const q = PROF[Math.max(0, Math.min(PROF.length - 1, Math.round((x + 6) / 0.5)))]; railPts.push([x, +(RAIL - (x < -6 || x > L + 12 ? dAtWorld((TH0 + x / R) * R) : q.d)).toFixed(2)]); }

// ---- 足場：円周プロファイルから ----
const platforms: PlatformData[] = [];
const labels: { x0: number; x1: number; name: string }[] = [];
let cur: { x0: number; x1: number; y: number; o: number } | null = null;
const flush = () => { if (cur && cur.x1 - cur.x0 >= 0.9) platforms.push({ type: 'roof', x0: +cur.x0.toFixed(2), x1: +cur.x1.toFixed(2), y: +cur.y.toFixed(2), solid: true, bottom: 0, style: cur.o }); cur = null; };
for (const s of PROF) {
  const x = s.t;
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
console.log('platforms', platforms.length);

// ---- 自動検証しながら補助足場（シャボン足場）を足す ----
const helpers: PlatformData[] = [];
const stage: StageData & Record<string, unknown> = {
  id: 'expo-ring', version: 2, from: 'expo-ring-w', to: 'expo-ring-w', side: 'left', length: L, timeOfDay: 'day', seed: 2025, difficulty: 0.45,
  feel: STAGE_FEEL,
  path: { kind: 'circle', cx: 0, cz: 0, r: R, theta0: +TH0.toFixed(5), rail: RAIL },
  train: { vmax: 9, accel: 1.4, decel: 1.5 }, rail: railPts, platforms: [], buildings: [], items: [], hidden: [], checkpoints: [],
  signs: [], markers: [], branches: [], skyline: { cluster: 0, clusterX: 0, clusterHeight: 0 },
};
// 途中経過を保存し、補助足場を足したら手前の地点から再開する（周回コースは長いので毎回最初からだと遅い）
type Snap = { pl: ReturnType<typeof newPlayer>; s: number; v: number; tt: number; t: number };
let snaps: Snap[] = [];
const run = (fromX: number) => {
  stage.platforms = [...platforms, ...helpers].sort((a, b) => a.x0 - b.x0);
  const course = buildCourse(stage);
  const tr = new TrainState(stage.train, stage.length);
  let pl = newPlayer(0, stage.platforms.find(p => p.x0 <= 0 && p.x1 >= 0)?.y ?? platforms[0].y);
  let t = 0;
  snaps = snaps.filter(sn => sn.pl.x < fromX - 20);
  const sn = snaps[snaps.length - 1];
  if (sn) { pl = clonePlayer(sn.pl); tr.s = sn.s; tr.v = sn.v; tr.t = sn.tt; t = sn.t; }
  const ap = new Autopilot(course, feel, false);
  const dt = 1 / 120; let lastGround = { x: pl.x, y: pl.y }, nextSnap = t + 1;
  while (!tr.arrived && !pl.dead && t < 900) {
    tr.step(dt); stepPlayer(pl, ap.next(pl, tr, t), tr.s, t, dt, course, feel, false); t += dt;
    if (pl.grounded) {
      lastGround = { x: pl.x, y: pl.y };
      if (t > nextSnap) { snaps.push({ pl: clonePlayer(pl), s: tr.s, v: tr.v, tt: tr.t, t }); nextSnap = t + 1; }
    }
  }
  return { ok: tr.arrived && !pl.dead, pl, lastGround, t };
};
let fromX = 1e9, lastFail = -1, sameFail = 0;
for (let it = 0; it < 600; it++) {
  const r = run(fromX);
  if (r.ok) { console.log('validated after', it, 'helpers, time', r.t.toFixed(1)); break; }
  // 失敗地点の先にある次の足場
  const x = r.lastGround.x, y = r.lastGround.y;
  fromX = x;
  if (Math.abs(x - lastFail) < 0.5) sameFail++; else sameFail = 0;
  lastFail = x;
  const edge = stage.platforms.filter(p => p.x0 <= x + 0.5 && p.x1 >= x - 0.5 && Math.abs(p.y - y) < 0.35).reduce((a, p) => Math.max(a, p.x1), x);
  const next = stage.platforms.filter(p => p.x0 > edge + 0.2 && p.x1 - p.x0 >= 2.5).sort((a, b) => a.x0 - b.x0)[0];
  const wall = r.pl.dead === 'left_behind';
  let hx: number, hy: number;
  if (wall) {
    // 高い壁：壁の上端の少し下から手前へ、階段状にシャボン足場を並べる
    const w = stage.platforms.filter(p => p.solid && p.x0 > x - 0.5 && p.y > y + feel.player.stepHeight).sort((a, b) => a.x0 - b.x0)[0];
    const wx = w ? w.x0 : x + 3, wy = w ? w.y : y + 3;
    // 必要な段数ぶん、壁の上端から手前へ下りる階段を一度に置く（既にある段は飛ばす）
    const steps = Math.max(1, Math.ceil((wy - y) / 1.5) - 1);
    let added = false;
    for (let j = 0; j < steps + sameFail; j++) {
      const sx = wx - 3.4 - 4.5 * j, sy = wy - 1.5 * (j + 1);
      if (sy < 3) break;
      if (helpers.some(h => Math.abs(h.x0 - sx) < 1 && Math.abs(h.y - sy) < 0.5)) continue;
      helpers.push({ type: 'bubble' as PlatformData['type'], x0: +sx.toFixed(2), x1: +(sx + 2.6).toFixed(2), y: +sy.toFixed(2), solid: false, bottom: sy - 0.5, style: 0 });
      added = true;
    }
    hx = wx - 3.0; hy = wy - 1.8;
    if (added) { if (it % 25 === 0) console.log('iter', it, 'wall at', wx.toFixed(1), 'helpers', helpers.length); continue; }
    hx = wx - 2.0; hy = wy; // 最後の手段：壁の上端と同じ高さを手前へ延ばす
    if (sameFail > 6) { console.log('give up wall at', wx); break; }
  } else if (r.pl.dead === 'fall') {
    // 落ちた地点の手前にある最後の足場の端から、次の足場までの間に置く
    const before = stage.platforms.filter(p => p.x1 <= r.pl.x + 0.3 && p.x1 >= x - 0.5).sort((a, b) => b.x1 - a.x1)[0];
    const e2 = before ? before.x1 : edge, y2 = before ? before.y : y;
    const n2 = stage.platforms.filter(p => p.x0 > e2 + 0.2 && p.x1 - p.x0 >= 2.5).sort((a, b) => a.x0 - b.x0)[0];
    if (!n2) break;
    const gap = n2.x0 - e2, dy = n2.y - y2;
    hx = Math.max(e2 + 1.0, e2 + Math.min(gap * 0.5, 5) - 1.2 - (sameFail % 3) * 0.8);
    hy = dy > 1.5 ? y2 + Math.min(2.0, dy * 0.6) : Math.max(Math.min(n2.y, y2 + 1), y2 - 1.5) - (gap > 8 ? 0.3 : 0);
  } else if (next) {
    const gap = next.x0 - edge;
    const dy = next.y - y;
    hx = Math.max(edge + 1.0, edge + Math.min(gap * 0.5, 5) - 1.2 - (sameFail % 3) * 0.8); hy = dy > 1.5 ? y + Math.min(2.0, dy * 0.6) : Math.max(Math.min(next.y, y + 1), y - 1.5) - (gap > 8 ? 0.3 : 0);
  } else break;
  hy = Math.max(3, hy);
  helpers.push({ type: 'bubble' as PlatformData['type'], x0: +hx.toFixed(2), x1: +(hx + 2.6).toFixed(2), y: +hy.toFixed(2), solid: false, bottom: hy - 0.5, style: 0 });
  if (it % 25 === 0) console.log('iter', it, 'fail at', x.toFixed(1), y.toFixed(1), 'pl', r.pl.x.toFixed(1), r.pl.y.toFixed(1), r.pl.dead, 'edge', edge.toFixed(1), 'h', hx.toFixed(1), hy.toFixed(1), helpers.length);
  if (it === 599) console.log('WARN: not validated');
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
// テクスチャの詰め込みは scripts/expo/atlas.py が行う。ここでは残す三角形と UV・画像番号を書き出す
const outFar: number[] = [], outPos: number[] = [], outUv: number[] = [], outImg: number[] = [], outCol: number[] = [];
const PAL = [[0.95, 0.62, 0.45], [0.47, 0.7, 0.86], [0.96, 0.82, 0.42], [0.55, 0.78, 0.6], [0.88, 0.58, 0.7], [0.66, 0.62, 0.86], [0.92, 0.9, 0.84], [0.5, 0.8, 0.8], [0.98, 0.7, 0.55], [0.75, 0.75, 0.72]];
F.forEach((f, fi) => {
  const p = f.pos;
  for (let i = 0, ti = 0; i < p.length; i += 9, ti++) {
    // 世界座標のまま使う（ゲーム側が円周コースに合わせてカメラとキャラを動かす）
    const a = [p[i], p[i + 1], p[i + 2]], b = [p[i + 3], p[i + 4], p[i + 5]], c = [p[i + 6], p[i + 7], p[i + 8]];
    const ra = Math.hypot(a[0], a[2]), rb = Math.hypot(b[0], b[2]), rc = Math.hypot(c[0], c[2]);
    const thc = Math.atan2(a[2] + b[2] + c[2], a[0] + b[0] + c[0]);
    const rCut = R + dAtWorld(thc * R) - 2.5;
    if (ra < rCut && rb < rCut && rc < rCut) continue; // カメラ側（内側）は切り取る
    if (Math.min(ra, rb, rc) > R + 520) continue;
    if (Math.max(a[1], b[1], c[1]) < 0.3) continue; // 地面に張り付いた面
    // 遠くの細かい三角形は見えないので間引く（容量削減）
    const far = Math.max(0, Math.min(ra, rb, rc) - R);
    if (far > 40) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (area < Math.min(1.2, 0.002 * far * far / 10)) continue;
    }
    outPos.push(...a, ...b, ...c);
    outUv.push(...f.uv.slice(ti * 6, ti * 6 + 6));
    outImg.push(f.img[ti]); outFar.push(+far.toFixed(1));
    let col: number[];
    if (f.kind === 'ring') col = [0.78, 0.56, 0.36];
    else {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const up = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1);
      const base = PAL[(fi * 7) % PAL.length];
      col = up > 0.7 ? base.map(v => Math.min(1, v * 0.55 + 0.45)) : base.map(v => v * 0.82);
    }
    outCol.push(...col);
  }
});
writeFileSync(new URL('stage.json', DIR), JSON.stringify(stage));
writeFileSync(new URL('mesh-raw.json', DIR), JSON.stringify({ images: src.images, pos: outPos.map(v => +v.toFixed(2)), uv: outUv, img: outImg, col: outCol, far: outFar }));
console.log('tris', outImg.length, 'textured', outImg.filter(v => v >= 0).length);
