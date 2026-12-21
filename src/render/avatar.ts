// プレイヤーキャラの見た目（標準のハコビと、読み込んだ VRM モデルで共通の形）
import * as THREE from 'three';

export interface AnimState { speed: number; grounded: boolean; vy: number; gliding: boolean; jumpEvent: number; landed: number; dead: boolean; bonk: number }
export interface Avatar {
  root: THREE.Group;
  tumble: number;
  canopyOpen: number;
  animate(dt: number, st: AnimState, reduced: boolean): void;
  updateScarf(dt: number, worldVel: THREE.Vector3): void;
  setXray(on: boolean, color?: number): void;
  /** 目線を向ける相手（VRM のみ。カメラ＝窓の方を見る） */
  setLookTarget?(o: THREE.Object3D | null): void;
  dispose?(): void;
}

export interface AvatarDef {
  id: string; ja: string; en: string;
  /** VRM ファイルの URL（標準キャラは無し） */
  url?: string;
  /** VRM 読み込みモジュール（非公開ビルドだけが持つ） */
  loader?: () => Promise<{ createVrmAvatar(buf: ArrayBuffer, scale: number): Promise<Avatar> }>;
}
