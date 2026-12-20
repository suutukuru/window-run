// 自動操縦。タイトル画面のデモ走行と、コースのクリア可能性の自動検証に使う。
import { CourseIndex, PlayerState, clonePlayer, stepPlayer, Input } from './physics';
import { TrainState } from './train';
import type { Feel } from './types';

interface Plan { hold1: number; dj: number; hold2: number }

const PLANS: Plan[] = (() => {
  const out: Plan[] = [];
  for (const hold1 of [0.06, 0.14, 0.24, 9]) {
    out.push({ hold1, dj: -1, hold2: 0 });
    for (const dj of [0.18, 0.28, 0.38, 0.48, 0.58, 0.7, 0.85]) {
      if (dj <= hold1 + 0.03 && hold1 < 9) continue;
      for (const hold2 of [0.1, 9]) out.push({ hold1: hold1 >= 9 ? Math.min(dj - 0.04, 9) : hold1, dj, hold2 });
    }
  }
  return out;
})();

function planInput(plan: Plan, tp: number, dt: number): Input {
  const pressed = tp < dt * 0.5 || (plan.dj > 0 && Math.abs(tp - plan.dj) < dt * 0.5);
  let held = tp < plan.hold1;
  if (plan.dj > 0 && tp >= plan.dj - dt * 0.5) held = tp < plan.dj + plan.hold2;
  return { pressed, held };
}

export class Autopilot {
  private plan: Plan | null = null;
  private tp = 0;
  constructor(private course: CourseIndex, private feel: Feel, private canGlide = true, private dt = 1 / 120) {}
  reset() { this.plan = null; this.tp = 0; }

  private simulate(p0: PlayerState, tr0: TrainState, t0: number, plan: Plan | null, maxT: number) {
    const p = clonePlayer(p0);
    const tr = Object.assign(Object.create(Object.getPrototypeOf(tr0)), tr0) as TrainState;
    let t = t0, tp = 0, wasAir = !p.grounded, bonked = false, tAir = -1, tBonk = -1;
    const dt = this.dt;
    while (tp < maxT) {
      tr.step(dt);
      const inp = plan ? planInput(plan, tp, dt) : { pressed: false, held: false };
      stepPlayer(p, inp, tr.s, t, dt, this.course, this.feel, this.canGlide);
      t += dt; tp += dt;
      if (p.bonk > 0.3 && !bonked) { bonked = true; tBonk = tp; }
      if (p.dead) return { ok: false, tp, p, tr, t, bonked, tAir, tBonk };
      if (!p.grounded) { wasAir = true; if (tAir < 0) tAir = tp; }
      if (plan && wasAir && p.grounded && tp > 0.05) return { ok: true, tp, p, tr, t, bonked, tAir, tBonk };
      if (tr.arrived && p.grounded) return { ok: true, tp, p, tr, t, bonked, tAir, tBonk };
    }
    return { ok: !plan ? !p.dead : false, tp, p, tr, t, bonked, tAir, tBonk };
  }

  private runway(p: PlayerState, tr: TrainState, t: number): number {
    const r = this.simulate(p, tr, t, null, 0.8);
    const lagPenalty = Math.max(0, -r.p.dx) * 0.2;
    if (r.p.dead || !r.p.grounded) return r.tp - lagPenalty;
    return 0.8 - lagPenalty - (r.bonked ? 0.4 : 0);
  }

  next(p: PlayerState, tr: TrainState, t: number): Input {
    const dt = this.dt;
    if (this.plan) {
      const inp = planInput(this.plan, this.tp, dt);
      this.tp += dt;
      if (this.tp > 0.1 && p.grounded) { this.plan = null; }
      else if (this.tp > 4) this.plan = null;
      return inp;
    }
    if (!p.grounded) {
      // 想定外の空中状態：可能ならダブルジャンプで立て直す
      const r = this.simulate(p, tr, t, null, 2);
      if (!r.ok && p.airJumps > 0 && p.vy < 0) {
        const plan = { hold1: 0, dj: 0.0001, hold2: 9 };
        const r2 = this.simulate(p, tr, t, { hold1: 0, dj: 0, hold2: 9 }, 3);
        if (r2.ok) { this.plan = plan; this.tp = 0; return { pressed: true, held: true }; }
      }
      return { pressed: false, held: this.canGlide && p.vy < 0 && !r.ok };
    }
    const look = this.simulate(p, tr, t, null, 0.6);
    const lagging = look.p.dx < p.dx - 0.05;
    const trouble = look.p.dead || look.bonked || look.tAir >= 0 || lagging;
    if (!trouble) return { pressed: false, held: false };
    const edgeSoon = look.tAir >= 0 && look.tAir < 0.07;
    const wallSoon = look.bonked && look.tBonk < 0.1;
    if (!edgeSoon && !look.bonked && !lagging) return { pressed: false, held: false };
    let best: Plan | null = null, bestScore = -Infinity;
    for (const plan of PLANS) {
      const r = this.simulate(p, tr, t, plan, 3.5);
      if (!r.ok) continue;
      const rw = this.runway(r.p, r.tr, r.t);
      const score = rw * 2 - (plan.dj > 0 ? 0.15 : 0) - (plan.hold2 > 1 ? 0.1 : 0) - r.tp * 0.05 + r.p.y * 0.01;
      if (score > bestScore) { bestScore = score; best = plan; }
    }
    const mustGo = edgeSoon || wallSoon || lagging;
    if (best && (mustGo || bestScore > 1.0)) {
      this.plan = best; this.tp = dt;
      return planInput(best, 0, dt);
    }
    return { pressed: false, held: false };
  }
}
