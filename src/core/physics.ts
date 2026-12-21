// エンジン非依存のゲームロジック（ミス判定・着地・ジャンプ）。docs/game-logic.md 参照。
import type { Feel, PlatformData, StageData } from './types';

export class CourseIndex {
  readonly platforms: PlatformData[];
  private cell = 8;
  private buckets = new Map<number, number[]>();
  constructor(platforms: PlatformData[]) {
    this.platforms = platforms;
    platforms.forEach((p, i) => {
      const c0 = Math.floor(p.x0 / this.cell), c1 = Math.floor(p.x1 / this.cell);
      for (let c = c0; c <= c1; c++) {
        let b = this.buckets.get(c);
        if (!b) { b = []; this.buckets.set(c, b); }
        b.push(i);
      }
    });
  }
  query(x0: number, x1: number, out: number[] = []): number[] {
    out.length = 0;
    const c0 = Math.floor(x0 / this.cell), c1 = Math.floor(x1 / this.cell);
    for (let c = c0; c <= c1; c++) {
      const b = this.buckets.get(c);
      if (!b) continue;
      for (const i of b) {
        const p = this.platforms[i];
        if (p.x1 >= x0 && p.x0 <= x1 && out.indexOf(i) < 0) out.push(i);
      }
    }
    return out;
  }
  static top(p: PlatformData, t: number): number {
    if (!p.move) return p.y;
    return p.y + p.move.amp * Math.sin((t / p.move.period) * Math.PI * 2 + p.move.phase);
  }
  /** x付近で y 以下にある最も高い床（影の表示用） */
  floorBelow(x: number, y: number, hw: number, t: number): { top: number; index: number } | null {
    const ids = this.query(x - hw, x + hw, tmp);
    let best = -Infinity, bi = -1;
    for (const i of ids) {
      const p = this.platforms[i];
      if (p.x1 < x - hw || p.x0 > x + hw) continue;
      const top = CourseIndex.top(p, t);
      if (top <= y + 0.05 && top > best) { best = top; bi = i; }
    }
    return bi < 0 ? null : { top: best, index: bi };
  }
}
const tmp: number[] = [];
const tmp2: number[] = [];

export type DeathCause = 'fall' | 'left_behind';

export interface PlayerState {
  x: number; y: number; vy: number; dx: number;
  grounded: boolean; ground: number;
  airJumps: number; jumped: boolean; cut: boolean;
  coyote: number; buffer: number;
  gliding: boolean; glideTime: number;
  dead: DeathCause | null;
  bonk: number;       // 壁に当たった直後のタイマー（演出用）
  landed: number;     // 着地イベント（演出用、着地時の落下速度）
  jumpEvent: 0 | 1 | 2; // 1=ジャンプ 2=ダブルジャンプ（演出用、毎フレームリセット）
  lastGroundY: number;
}

/** ステージごとの操作感の上書きを反映する */
export function mergeFeel(base: Feel, o?: { jumpVelocity?: number; doubleJumpVelocity?: number; stepHeight?: number }): Feel {
  if (!o) return base;
  const { stepHeight, ...rest } = o;
  return { ...base, ...rest, player: { ...base.player, ...(stepHeight !== undefined ? { stepHeight } : {}) } };
}
export function newPlayer(x: number, y: number): PlayerState {
  return { x, y, vy: 0, dx: 0, grounded: true, ground: -1, airJumps: 1, jumped: false, cut: false,
    coyote: 0, buffer: 0, gliding: false, glideTime: 0, dead: null, bonk: 0, landed: 0, jumpEvent: 0, lastGroundY: y };
}
export function clonePlayer(p: PlayerState): PlayerState { return { ...p }; }

export interface Input { pressed: boolean; held: boolean }

/**
 * 1ステップ進める。s = 電車に同期した基準位置、t = ステージ経過時間
 */
export function stepPlayer(p: PlayerState, input: Input, s: number, t: number, dt: number, course: CourseIndex, feel: Feel, canGlide = true) {
  p.jumpEvent = 0; p.landed = 0;
  if (p.dead) return;
  const hw = feel.player.halfWidth, H = feel.player.height, step = feel.player.stepHeight;
  if (p.bonk > 0) p.bonk -= dt;

  if (input.pressed) p.buffer = feel.jumpBuffer; else p.buffer = Math.max(0, p.buffer - dt);
  if (p.grounded) p.coyote = feel.coyoteTime; else p.coyote = Math.max(0, p.coyote - dt);

  // ジャンプ
  if (p.buffer > 0) {
    if (p.grounded || (p.coyote > 0 && !p.jumped)) {
      p.vy = feel.jumpVelocity; p.grounded = false; p.coyote = 0; p.buffer = 0;
      p.jumped = true; p.cut = false; p.airJumps = 1; p.jumpEvent = 1; p.ground = -1;
    } else if (p.airJumps > 0) {
      p.vy = feel.doubleJumpVelocity; p.airJumps = 0; p.buffer = 0; p.cut = false; p.jumpEvent = 2; p.gliding = false;
    }
  }
  // 早く離すと低いジャンプ
  if (!input.held && p.vy > 0 && p.jumped && !p.cut) { p.vy *= feel.jumpCutMultiplier; p.cut = true; }

  // 重力・滑空
  p.gliding = false;
  if (!p.grounded) {
    if (canGlide && input.held && p.vy < -feel.glide.minFallSpeedToStart && p.glideTime < feel.glide.maxTime) {
      p.gliding = true; p.glideTime += dt;
      p.vy = Math.min(-feel.glide.fallSpeed, p.vy + feel.glide.decel * dt);
      if (p.vy > -feel.glide.fallSpeed) p.vy = -feel.glide.fallSpeed;
    } else {
      p.vy = Math.max(-feel.maxFallSpeed, p.vy - feel.gravity * dt);
    }
  }

  const prevY = p.y, prevX = p.x;
  p.y += p.vy * dt;

  // 横方向：基準位置に追従（遅れていれば少し速く走って取り戻す）
  if (p.dx < 0) p.dx = Math.min(0, p.dx + feel.catchUp.speed * dt);
  let nx = s + p.dx;
  const ids = course.query(Math.min(prevX, nx) - hw - 1, Math.max(prevX, nx) + hw + 1, tmp2);
  for (const i of ids) {
    const pl = course.platforms[i];
    if (!pl.solid) continue;
    const top = CourseIndex.top(pl, t);
    const bottom = pl.bottom ?? 0;
    // 壁の左面に衝突（段差より高い場合）
    if (prevX + hw <= pl.x0 + 0.001 && nx + hw > pl.x0 && p.y + step < top && p.y + H > bottom) {
      nx = pl.x0 - hw;
      if (p.bonk <= 0) p.bonk = 0.35;
    }
  }
  p.dx = nx - s;
  p.x = nx;
  if (p.dx < -feel.catchUp.maxLag) { p.dead = 'left_behind'; return; }

  // 縦方向：着地
  const ids2 = course.query(p.x - hw, p.x + hw, tmp2);
  if (p.vy <= 0) {
    let best = -Infinity, bi = -1;
    for (const i of ids2) {
      const pl = course.platforms[i];
      if (pl.x1 < p.x - hw || pl.x0 > p.x + hw) continue;
      const top = CourseIndex.top(pl, t);
      const tol = pl.move ? 0.35 : 0.0;
      const canLand = pl.solid
        ? (p.y <= top + tol && prevY >= top - step - 0.001)
        : (p.y <= top + tol && prevY >= top - 0.05 - (pl.move ? 0.3 : 0));
      if (canLand && top > best) { best = top; bi = i; }
    }
    if (bi >= 0) {
      if (!p.grounded) p.landed = -p.vy;
      p.y = best; p.vy = 0; p.grounded = true; p.ground = bi;
      p.airJumps = 1; p.jumped = false; p.cut = false; p.glideTime = 0; p.lastGroundY = best;
    } else {
      p.grounded = false; p.ground = -1;
    }
  } else {
    p.grounded = false; p.ground = -1;
  }

  if (p.y < feel.deathY) p.dead = 'fall';
}

export function buildCourse(stage: StageData) { return new CourseIndex(stage.platforms); }

/** レールの奥行き z(x)。制御点間を smoothstep で補間 */
export function railZ(rail: [number, number][], x: number): number {
  if (x <= rail[0][0]) return rail[0][1];
  for (let i = 1; i < rail.length; i++) {
    if (x <= rail[i][0]) {
      const [x0, z0] = rail[i - 1], [x1, z1] = rail[i];
      const u = (x - x0) / Math.max(1e-6, x1 - x0);
      const k = u * u * (3 - 2 * u);
      return z0 + (z1 - z0) * k;
    }
  }
  return rail[rail.length - 1][1];
}
