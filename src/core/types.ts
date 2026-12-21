// エンジン非依存のコースデータ型。docs/course-format.md と対応。
export type PlatformType =
  | 'roof' | 'station' | 'ledge' | 'sign' | 'walkway' | 'vent' | 'mover' | 'tank' | 'bubble';

export interface MoveSpec { amp: number; period: number; phase: number }

export interface PlatformData {
  type: PlatformType;
  x0: number; x1: number;
  /** 上面の高さ(m) */
  y: number;
  /** solid=側面にもぶつかる（建物）。false=上からのみ乗れる（すり抜け床） */
  solid: boolean;
  /** 見た目用の下端（solid は通常 0 = 地面） */
  bottom?: number;
  move?: MoveSpec;
  /** 見た目のスタイル番号 */
  style?: number;
}

export interface BuildingData {
  x0: number; x1: number; z0: number; z1: number; h: number;
  style: number;
  /** 'fade': 車窓とキャラの間に入ったら半透明 / 'hide': 演出で隠す（透過しない） / 'none' */
  occlude?: 'fade' | 'hide' | 'none';
  /** 屋上設備などの装飾を置かない */
  plain?: boolean;
  kind?: 'apartment' | 'office' | 'shop' | 'tower' | 'station' | 'walkway' | 'house';
}

export interface ItemData { type: 'ticket' | 'stamp'; x: number; y: number }
export interface SpanData { x0: number; x1: number }
export interface SignData { x: number; y: number; z: number; w: number; h: number; tex: number; facing?: 'front' | 'side'; pole?: boolean }
export interface MarkerData { type: 'exit' | 'branch'; x: number; y: number; z: number }

export interface StageData {
  id: string;
  version: number;
  from: string; to: string;
  side: 'left' | 'right';
  length: number;
  timeOfDay: 'morning' | 'day' | 'sunset' | 'night';
  seed: number;
  difficulty: number;
  train: { vmax: number; accel: number; decel: number };
  /** レールの奥行き制御点 [x, z] */
  rail: [number, number][];
  platforms: PlatformData[];
  buildings: BuildingData[];
  items: ItemData[];
  hidden: SpanData[];
  checkpoints: number[];
  signs: SignData[];
  markers: MarkerData[];
  branches: unknown[];
  skyline: { cluster: number; clusterX: number; clusterHeight: number };
  /** ステージ固有のカメラ設定（省略時は feel.json） */
  /** fixed = 高さを固定（乗り物が決まった高さを走る）、hfov = 水平画角の上書き */
  camera?: { height: number; fixed?: boolean; /** 窓をリングの内側へ寄せる量 (m) */ inset?: number; hfov?: number };
  /** 円周コース（省略時は直線）。cx, cz = 中心、r = キャラが走る半径、theta0 = x=0 の角度 */
  path?: { kind: 'circle'; cx: number; cz: number; r: number; theta0: number; rail?: number; camR?: number; inward?: boolean };
  /** ステージ固有の操作感の上書き（例：二段ジャンプを高く） */
  feel?: { jumpVelocity?: number; doubleJumpVelocity?: number; /** 自動で登れる段差 (m) */ stepHeight?: number };
  /** 実データのメッシュで描画するステージ（手続き生成の街を使わない） */
  realScene?: boolean;
  /** 円形の手すり（リングの内縁など）。heights は 2° ごとのデッキの高さ */
  railing?: { cx: number; cz: number; r: number; heights: number[] };
  /** 区間内の建物名（HUD表示用） */
  labels?: { x0: number; x1: number; name: string }[];
  /** 非公開ステージの出典表記 */
  privateNote?: string;
}

/** 実データメッシュ（Int16 量子化座標を base64 で格納） */
export interface SceneData {
  scale: number;
  /** page = テクスチャのページ番号（-1 = テクスチャなし・三角形ごとの色、-2 = テクスチャなしの木部：木目を貼る） */
  groups: { page: number; pos: string; uv?: string; triColor?: string }[];
  pages: number;
  /** ページ画像の URL（ビルド時に埋め込み） */
  texUrls?: string[];
}

export interface Feel {
  gravity: number; jumpVelocity: number; doubleJumpVelocity: number; jumpCutMultiplier: number;
  maxFallSpeed: number; coyoteTime: number; jumpBuffer: number;
  glide: { fallSpeed: number; maxTime: number; decel: number; minFallSpeedToStart: number };
  player: { halfWidth: number; height: number; stepHeight: number; visualScale: number };
  catchUp: { speed: number; maxLag: number };
  deathY: number;
  train: { vmax: number; accel: number; decel: number };
  camera: { height: number; horizontalFov: number; yawDeg: number; anchor: number; pitchMinDeg: number; pitchMaxDeg: number };
}
