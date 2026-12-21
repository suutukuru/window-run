// コース座標（x = 進行距離, y = 高さ, z = カメラからの奥行き。レールは z ≒ -17）を世界座標に写す。
// 通常のステージは直線（そのまま）。円周コースでは、キャラは半径 r の円上を走り、
// カメラは同じ中心の内側の円を回って外向き（大屋根リングの方）を見る。
import * as THREE from 'three';
import type { StageData } from './types';

export class StagePath {
  readonly curved: boolean;
  private cx = 0; private cz = 0; private r = 1; private th0 = 0; private rail = -17;
  constructor(stage: StageData) {
    const p = stage.path;
    this.curved = !!p && p.kind === 'circle';
    if (p) { this.cx = p.cx; this.cz = p.cz; this.r = p.r; this.th0 = p.theta0; this.rail = p.rail ?? -17; }
  }
  /** 進行距離 x における角度 */
  theta(x: number) { return this.th0 + x / this.r; }
  /** コース座標 → 世界座標 */
  pos(x: number, y: number, z: number, out = new THREE.Vector3()) {
    if (!this.curved) return out.set(x, y, z);
    const th = this.theta(x), rr = this.r + (this.rail - z);
    return out.set(this.cx + rr * Math.cos(th), y, this.cz + rr * Math.sin(th));
  }
  /** コース座標の +x 方向を世界の接線に合わせる Y 回転 */
  yaw(x: number) { return this.curved ? -this.theta(x) - Math.PI / 2 : 0; }
}
