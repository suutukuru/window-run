// コース座標（x = 進行距離, y = 高さ, z = カメラからの奥行き。z < 0 が窓の外の奥）を世界座標に写す。
// 通常のステージは直線（そのまま）。円周コースでは、カメラ（乗り物）が半径 camR の円を回り、
// inward = true なら中心向き、false なら外向きに窓の外を見る。x は半径 r の円上の弧長。
import * as THREE from 'three';
import type { StageData } from './types';

export class StagePath {
  readonly curved: boolean;
  private cx = 0; private cz = 0; private r = 1; private camR = 1; private th0 = 0; private inward = false;
  constructor(stage: StageData) {
    const p = stage.path;
    this.curved = !!p && p.kind === 'circle';
    if (p) {
      this.cx = p.cx; this.cz = p.cz; this.r = p.r; this.th0 = p.theta0; this.inward = !!p.inward;
      this.camR = p.camR ?? p.r + (p.rail ?? -17);
    }
  }
  /** 進行距離 x における角度 */
  theta(x: number) { return this.inward ? this.th0 - x / this.r : this.th0 + x / this.r; }
  /** コース座標 → 世界座標 */
  pos(x: number, y: number, z: number, out = new THREE.Vector3()) {
    if (!this.curved) return out.set(x, y, z);
    const th = this.theta(x), rr = this.inward ? this.camR + z : this.camR - z;
    return out.set(this.cx + rr * Math.cos(th), y, this.cz + rr * Math.sin(th));
  }
  /** コース座標の +x 方向を世界の接線に合わせる Y 回転 */
  yaw(x: number) {
    if (!this.curved) return 0;
    const th = this.theta(x);
    return this.inward ? Math.PI / 2 - th : -th - Math.PI / 2;
  }
}
