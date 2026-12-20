// 電車の速度プロファイル。キャラクターの前進はこれに同期する。
export interface TrainSpec { vmax: number; accel: number; decel: number }

export class TrainState {
  s = 0; v = 0; t = 0; arrived = false;
  constructor(public spec: TrainSpec, public length: number) {}
  reset(s = 0, v = 0) { this.s = s; this.v = v; this.t = 0; this.arrived = false; }
  step(dt: number) {
    if (this.arrived) { this.v = 0; return; }
    const { vmax, accel, decel } = this.spec;
    const remain = this.length - this.s;
    const brakeDist = (this.v * this.v) / (2 * decel);
    if (remain <= brakeDist + 0.01) {
      // 停止位置に合わせて減速
      this.v = remain > 0 ? Math.sqrt(Math.max(0, 2 * decel * remain)) : 0;
      if (remain < 0.02 || this.v < 0.05) { this.s = this.length; this.v = 0; this.arrived = true; return; }
    } else {
      this.v = Math.min(vmax, this.v + accel * dt);
    }
    this.s += this.v * dt;
    this.t += dt;
  }
}

/** 位置 s における巡航プロファイル上の速度（コース生成用） */
export function speedAt(spec: TrainSpec, length: number, s: number): number {
  const vAcc = Math.sqrt(2 * spec.accel * Math.max(0, s));
  const vDec = Math.sqrt(2 * spec.decel * Math.max(0, length - s));
  return Math.min(spec.vmax, vAcc, vDec);
}
