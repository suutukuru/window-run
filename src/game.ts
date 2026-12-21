// ゲーム本体：シミュレーション（固定ステップ）と描画の同期、カメラ、入力
import * as THREE from 'three';
import feelJson from './config/feel.json';
import type { Feel, StageData } from './core/types';
import { SCENES } from './data/stages';
import { buildCourse, CourseIndex, newPlayer, PlayerState, railZ, stepPlayer, Input as SimInput } from './core/physics';
import { TrainState } from './core/train';
import { mergeFeel } from './core/physics';
import { Autopilot } from './core/autopilot';
import { World, getAssets } from './render/world';
import { Character } from './render/character';
import type { Avatar } from './render/avatar';
import { makeAvatar } from './render/avatars';
import { Effects } from './render/effects';
import { audio } from './audio/audio';
import { save } from './save';

export const feel = feelJson as unknown as Feel;
const DT = 1 / 120;
// テスト用：?autoplay=1 でプレイ中も自動操縦
const DEBUG_AUTOPLAY = typeof location !== 'undefined' && /[?&]autoplay=1/.test(location.search);

export type GameMode = 'play' | 'attract';
export type GamePhase = 'countdown' | 'run' | 'dying' | 'missed' | 'arrived' | 'idle';

export interface RunStats { tickets: number; stamps: boolean[]; misses: number; usedCheckpoint: boolean; time: number }
export interface GameEvents {
  onCountdown?(n: number): void;
  onMiss?(cause: string): void;
  onRespawn?(fromCheckpoint: boolean): void;
  /** 指定するとミス後に自動リトライせず、選択を待つ（テスト用の「続きから」） */
  onMissChoice?(): void;
  onArrive?(stats: RunStats): void;
  onPickup?(type: 'ticket' | 'stamp', stats: RunStats): void;
  onHint?(key: string | null): void;
  onHidden?(on: boolean): void;
  /** 実データステージで、いま上にいる建物の名前 */
  onLabel?(name: string | null): void;
}

export class InputState {
  held = false; private pressQueue = 0; enabled = false;
  private pointers = new Set<number>();
  private keys = new Set<string>();
  private padHeld = false;
  constructor(private el: HTMLElement) {
    const down = (e: PointerEvent) => {
      if (!this.enabled) return;
      if ((e.target as HTMLElement).closest('[data-noinput]')) return;
      const side = save.settings.buttonSide;
      if (side === 'right' && e.clientX < innerWidth / 2) return;
      if (side === 'left' && e.clientX > innerWidth / 2) return;
      e.preventDefault();
      this.pointers.add(e.pointerId); this.pressQueue++; this.held = true;
      audio.unlock();
    };
    const up = (e: PointerEvent) => { this.pointers.delete(e.pointerId); this.refresh(); };
    el.addEventListener('pointerdown', down);
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (['Space', 'ArrowUp', 'KeyW', 'KeyZ', 'KeyX'].includes(e.code)) {
        e.preventDefault();
        if (!this.keys.has(e.code)) { this.keys.add(e.code); this.pressQueue++; }
        this.refresh();
      }
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.refresh(); });
    addEventListener('blur', () => { this.keys.clear(); this.pointers.clear(); this.refresh(); });
  }
  private refresh() { this.held = this.pointers.size > 0 || this.keys.size > 0 || this.padHeld; }
  pollPad() {
    const pads = navigator.getGamepads?.() ?? [];
    let h = false;
    for (const p of pads) if (p && (p.buttons[0]?.pressed || p.buttons[1]?.pressed)) h = true;
    if (h && !this.padHeld && this.enabled) this.pressQueue++;
    this.padHeld = h; this.refresh();
  }
  consume(): SimInput { const pressed = this.pressQueue > 0; if (pressed) this.pressQueue--; return { pressed, held: this.held }; }
  clear() { this.pressQueue = 0; this.pointers.clear(); this.keys.clear(); this.refresh(); }
}

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
  input: InputState;
  events: GameEvents = {};
  stage!: StageData;
  world: World | null = null;
  character: Avatar;
  effects: Effects;
  private shadow: THREE.Mesh;
  private course!: CourseIndex;
  train!: TrainState;
  player!: PlayerState;
  private auto: Autopilot | null = null;
  mode: GameMode = 'attract';
  phase: GamePhase = 'idle';
  paused = false;
  stats: RunStats = { tickets: 0, stamps: [false, false, false], misses: 0, usedCheckpoint: false, time: 0 };
  private acc = 0;
  private t = 0;
  private phaseT = 0;
  private countdownN = 0;
  private camPitch = 0; private lookY = 10;
  private shake = 0;
  private wasHidden = false;
  private hintShown = new Set<string>();
  private combo = 0; private comboT = 0;
  private picked: { type: 'ticket' | 'stamp'; x: number; y: number; z: number }[] = [];
  private stampIds: number[] = [];
  checkpoint = 0;
  timeScale = 1;
  /** カメラの横位置の補正（タイトル画面でキャラを右側に見せる） */
  camBias = 0; camBiasTarget = 0;
  /** 視線の高さの補正（m）。タイトルではキャラを画面下寄りに */
  lookBias = 0;
  fps = 60;
  private fpsAcc = 0; private fpsN = 0;
  private lastVel = new THREE.Vector3();
  private prevPos = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: save.settings.quality !== 'low', powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.applyQuality();
    this.input = new InputState(canvas.parentElement!);
    this.camera.rotation.order = 'YXZ';
    this.character = new Character(undefined, feel.player.visualScale);
    this.scene.add(this.character.root);
    const A = getAssets();
    this.effects = new Effects(A.glow);
    this.scene.add(this.effects.points);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: A.shadow, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
    this.scene.add(this.shadow);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  applyQuality() {
    const q = save.settings.quality;
    const dpr = Math.min(devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(dpr);
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    const hf = THREE.MathUtils.degToRad(this.stage?.camera?.hfov ?? feel.camera.horizontalFov);
    let vf = 2 * Math.atan(Math.tan(hf / 2) / aspect);
    vf = Math.min(vf, THREE.MathUtils.degToRad(72));
    this.camera.fov = THREE.MathUtils.radToDeg(vf);
    this.camera.updateProjectionMatrix();
    this.effects?.setScale(h * this.renderer.getPixelRatio() / (2 * Math.tan(vf / 2)));
  }

  load(stage: StageData, mode: GameMode) {
    if (this.world) { this.scene.remove(this.world.group); this.world.dispose(); }
    this.stage = stage; this.mode = mode;
    this.sfeel = mergeFeel(feel, stage.feel);
    this.resize();
    this.world = new World(stage, save.settings.quality, SCENES[stage.id]);
    this.label = null;
    this.scene.add(this.world.group);
    const P = this.world.preset;
    this.scene.fog = new THREE.Fog(P.fog, P.fogNear, P.fogFar);
    this.renderer.toneMappingExposure = P.exposure;
    this.course = buildCourse(stage);
    this.train = new TrainState(stage.train, stage.length);
    this.auto = mode === 'attract' || DEBUG_AUTOPLAY ? new Autopilot(this.course, this.sfeel, true, DT) : null;
    this.stampIds = [];
    this.stats = { tickets: 0, stamps: stage.items.filter(i => i.type === 'stamp').map(() => false), misses: 0, usedCheckpoint: false, time: 0 };
    this.hintShown.clear();
    this.checkpoint = 0;
    this.reset(false);
    // 描画用シェーダを事前にコンパイル（初回のカクつき防止）
    this.renderer.compile(this.scene, this.camera);
  }

  /** 駅間の最初（または中間地点）からやり直す */
  /** キャラクターを差し替える（VRM は非同期で読み込む。失敗したら標準キャラのまま） */
  async useAvatar(id: string) {
    const av = await makeAvatar(id, feel.player.visualScale);
    this.scene.remove(this.character.root);
    this.character.dispose?.();
    this.character = av;
    this.scene.add(av.root);
    av.setLookTarget?.(this.camera);
    return av;
  }
  private label: string | null = null;
  /** ステージの上書きを反映した操作感 */
  private sfeel: Feel = feel;
  private camAlt = 0;
  /** カメラの高さ（実データステージは空飛ぶ車両として足場の高さに追従） */
  private baseCamY() { return this.stage.camera?.height ?? feel.camera.height; }

  /** 接地中の安全な位置の履歴（「続きから」用） */
  private safe: { x: number; y: number; s: number; v: number; t: number }[] = [];
  private safeT = 0;
  private deathT = 0;

  reset(fromCheckpoint: boolean) {
    const cp = fromCheckpoint ? this.checkpoint : 0;
    this.train.reset(cp, cp > 0 ? this.stage.train.vmax : 0);
    const startY = this.course.floorBelow(cp, 100, 0.3, 0)?.top ?? this.stage.platforms[0].y;
    this.respawnAt(cp, startY, cp > 0 ? this.timeAt(cp) : 0, !fromCheckpoint);
    if (!fromCheckpoint) this.safe = [];
  }

  /** ミスした少し前の安全な位置から再開する（アイテム・時間はそのまま） */
  continueFromMiss() {
    const pick = [...this.safe].reverse().find(q => q.t <= this.deathT - 1.4) ?? this.safe[0];
    if (!pick) { this.reset(false); return; }
    this.safe = this.safe.filter(q => q.t <= pick.t);
    this.stats.usedCheckpoint = true;
    this.train.reset(pick.s, pick.v);
    this.respawnAt(pick.x, pick.y, pick.t, false);
  }

  private respawnAt(x: number, y: number, t: number, full: boolean) {
    const startY = y;
    this.player = newPlayer(x, startY);
    this.t = t;
    if (full) {
      this.world!.resetItems();
      this.stats.tickets = 0; this.stats.stamps = this.stats.stamps.map(() => false); this.stats.usedCheckpoint = false;
      this.stats.time = 0;
    }
    this.auto?.reset();
    this.input.clear();
    this.effects.clear();
    this.character.tumble = 0;
    this.phase = 'countdown';
    this.countdownN = -1;
    this.phaseT = 0;
    this.lookY = startY + 1;
    this.camAlt = this.stage.realScene && !this.stage.camera?.fixed ? Math.max(this.baseCamY(), startY + 5) : this.baseCamY();
    this.camPitch = Math.atan2(this.lookY - this.camAlt, 14);
    this.combo = 0;
    this.wasHidden = false;
    this.events.onHidden?.(false);
  }
  private timeAt(s: number) { const tr = new TrainState(this.stage.train, this.stage.length); let t = 0; while (tr.s < s && t < 1000) { tr.step(1 / 60); t += 1 / 60; } return t; }

  get progress() { return Math.min(1, Math.max(0, this.train.s / this.stage.length)); }

  frame(rawDt: number) {
    const dt = Math.min(0.1, rawDt);
    this.fpsAcc += rawDt; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    this.input.pollPad();
    if (!this.paused && this.world) {
      this.acc += dt * this.timeScale;
      let steps = 0;
      while (this.acc >= DT && steps < 24) { this.simStep(); this.acc -= DT; steps++; }
      if (steps >= 24) this.acc = 0;
    }
    this.render(this.paused ? 0 : dt * this.timeScale);
  }

  private simStep() {
    this.phaseT += DT;
    const mode = this.mode;
    if (this.phase === 'countdown') {
      const first = this.train.s === 0 && this.stats.misses === 0 && mode === 'play';
      const total = mode === 'attract' ? 1.0 : first ? 2.4 : 0.7;
      const n = Math.ceil((total - this.phaseT) / (total / 2));
      if (mode === 'play' && n !== this.countdownN) { this.countdownN = n; this.events.onCountdown?.(Math.max(0, n)); }
      if (this.phaseT >= total) { this.phase = 'run'; this.phaseT = 0; this.events.onCountdown?.(-1); }
      // 待機中もアイテムの回転などは進める
      this.t += DT;
      return;
    }
    if (this.phase === 'dying') {
      // 落下を少し見せてからリトライ
      this.player.vy -= feel.gravity * DT; this.player.y += this.player.vy * DT;
      if (this.phaseT > 0.85 && mode === 'play' && this.events.onMissChoice) {
        this.phase = 'missed'; this.phaseT = 0;
        this.events.onMissChoice();
        return;
      }
      if (this.phaseT > 0.85) {
        const useCp = save.settings.assistCheckpoints && this.checkpoint > 0 && mode === 'play';
        if (useCp) this.stats.usedCheckpoint = true;
        this.reset(useCp);
        this.events.onRespawn?.(useCp);
      }
      this.train.step(DT); this.t += DT;
      return;
    }
    if (this.phase === 'arrived' || this.phase === 'missed') { this.t += DT; return; }
    if (this.phase !== 'run') return;

    this.train.step(DT);
    this.t += DT;
    this.stats.time += DT;
    const inp = this.auto ? this.auto.next(this.player, this.train, this.t) : this.input.consume();
    const p = this.player;
    stepPlayer(p, inp, this.train.s, this.t, DT, this.course, this.sfeel, true);

    if (p.jumpEvent === 1) { audio.play('jump'); { const w = this.wpos(p.x, p.y); this.effects.dust(w.x, p.y, w.z, 6); } }
    if (p.jumpEvent === 2) { audio.play('double'); { const w = this.wpos(p.x, p.y); this.effects.burst(w.x, p.y + 0.5, w.z, 14, 0xfff4e0, 3, 0.25, -2); } }
    if (p.landed > 3) { audio.play('land', p.landed); { const w = this.wpos(p.x, p.y); this.effects.dust(w.x, p.y, w.z, Math.min(16, 4 + p.landed)); } if (p.landed > 14 && !save.settings.reducedMotion) this.shake = 0.12; }
    if (p.bonk > 0.34) audio.play('bonk');
    if (p.gliding && this.character.canopyOpen < 0.1) audio.play('glide');

    // 安全な位置を記録（動く足場の上は除く）
    this.safeT -= DT;
    if (p.grounded && !p.dead && this.safeT <= 0) {
      const g = p.ground >= 0 ? this.course.platforms[p.ground] : undefined;
      if (!g?.move) {
        this.safe.push({ x: p.x, y: p.y, s: this.train.s, v: this.train.v, t: this.t });
        if (this.safe.length > 40) this.safe.shift();
      }
      this.safeT = 0.25;
    }

    // 中間地点
    for (const cp of this.stage.checkpoints) if (p.grounded && p.x >= cp && this.checkpoint < cp) this.checkpoint = cp;

    // アイテム
    const got = this.world!.collect(p.x, p.y, this.picked);
    for (const g of got) {
      if (g.type === 'ticket') {
        this.stats.tickets++;
        this.combo = this.comboT > 0 ? this.combo + 1 : 0; this.comboT = 0.7;
        audio.play('ticket', this.combo);
        this.effects.burst(g.x, g.y, g.z, 8, 0xffd34d, 3.5, 0.22, -4);
      } else {
        const idx = this.stage.items.filter(i => i.type === 'stamp').findIndex(i => Math.abs(i.x - g.x) < 0.01);
        if (idx >= 0) this.stats.stamps[idx] = true;
        audio.play('stamp');
        this.effects.burst(g.x, g.y, g.z, 30, 0xff6a3d, 5, 0.35, -3);
        this.effects.burst(g.x, g.y, g.z, 20, 0xfff4e0, 4, 0.25, -2);
      }
      this.events.onPickup?.(g.type, this.stats);
    }
    if (this.comboT > 0) this.comboT -= DT;

    // 隠れる区間
    const hid = this.stage.hidden.some(h => p.x > h.x0 - 2 && p.x < h.x1 + 1);
    if (hid !== this.wasHidden) { this.wasHidden = hid; this.events.onHidden?.(hid); }

    // ヒント（最初のステージのみ）
    if (mode === 'play' && save.settings.hints) this.updateHints();
    this.updateLabel();

    if (p.dead) {
      this.phase = 'dying'; this.phaseT = 0; this.deathT = this.t;
      this.stats.misses++;
      if (mode === 'play') { audio.play('miss'); if (!save.settings.reducedMotion) this.shake = 0.25; }
      this.events.onMiss?.(p.dead);
      if (mode === 'attract') { /* デモはそのままリトライ */ }
      return;
    }
    if (this.train.arrived && p.grounded) {
      this.phase = 'arrived'; this.phaseT = 0;
      if (mode === 'attract') { this.reset(false); return; }
      this.events.onArrive?.(this.stats);
    }
  }

  private updateLabel() {
    const L = this.stage.labels; if (!L) return;
    const x = this.player.x;
    const hit = L.find(l => x >= l.x0 && x <= l.x1)?.name ?? null;
    if (hit !== this.label) { this.label = hit; this.events.onLabel?.(hit); }
  }

  private updateHints() {
    if (this.stage.id !== 'osaka-fukushima') return;
    const x = this.player.x;
    const show = (k: string, at: number, until: number) => {
      if (x >= at && x < until && !this.hintShown.has(k)) { this.hintShown.add(k); this.events.onHint?.(k); }
      if (x >= until && this.hintShown.has(k) && !this.hintShown.has(k + ':off')) { this.hintShown.add(k + ':off'); this.events.onHint?.(null); }
    };
    show('hintTap', 22, 50); show('hintHold', 60, 95); show('hintDouble', 105, 150); show('hintGlide', 170, 215);
  }

  railZ(x: number) { return railZ(this.stage.rail, x); }
  private tmpV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private upAxis = new THREE.Vector3(0, 1, 0);
  /** レール上の点の世界座標 */
  private wpos(x: number, y: number) { return this.world!.path.pos(x, y, this.railZ(x), this.tmpV); }

  private render(dt: number) {
    if (!this.world) return;
    const p = this.player, cam = this.camera, C = feel.camera;
    const reduced = save.settings.reducedMotion;
    // キャラクター
    const z = this.railZ(p.x);
    const zAhead = this.railZ(p.x + 1.5);
    const yaw = Math.atan2(-(zAhead - z), 1.5);
    const path = this.world.path;
    path.pos(p.x, p.y, z, this.character.root.position);
    this.character.root.rotation.y = Math.PI / 2 - 0.55 + yaw + path.yaw(p.x);
    const speed = this.phase === 'run' ? this.train.v : 0;
    this.character.animate(dt, { speed, grounded: p.grounded || this.phase === 'countdown' || this.phase === 'arrived', vy: p.vy, gliding: p.gliding, jumpEvent: p.jumpEvent, landed: p.landed, dead: this.phase === 'dying', bonk: p.bonk }, reduced);
    const pos = this.character.root.position;
    if (dt > 0) { this.lastVel.subVectors(pos, this.prevPos).divideScalar(Math.max(dt, 1e-4)); }
    this.prevPos.copy(pos);
    this.character.updateScarf(Math.max(dt, 1 / 120), this.lastVel.clampLength(0, 20));
    this.character.setXray(true, this.wasHidden ? 0xffd34d : 0xfff4e0);

    // 影（着地点）
    const fb = this.phase === 'dying' ? null : this.course.floorBelow(p.x, p.y + 0.01, 0.1, this.t);
    if (fb) {
      const hgt = p.y - fb.top;
      const s = 1.1 / (1 + hgt * 0.12);
      this.shadow.visible = true;
      path.pos(p.x, fb.top + 0.03, this.railZ(p.x), this.shadow.position);
      this.shadow.scale.set(s * 1.2, s * 1.2, 1);
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.35, 1 - hgt * 0.05);
    } else this.shadow.visible = false;

    // カメラ（電車内の固定視点。頭の向きだけ上下に追従）
    this.camBias += (this.camBiasTarget - this.camBias) * Math.min(1, dt * 1.5);
    const camX = this.train.s - C.anchor - this.camBias;
    if (this.stage.realScene && !this.stage.camera?.fixed) {
      const want = Math.max(this.baseCamY(), (p.grounded ? p.y : p.lastGroundY) + 5);
      this.camAlt += (want - this.camAlt) * Math.min(1, dt * 0.9);
    }
    let camY = this.camAlt;
    let roll = 0, pitchJ = 0;
    if (!reduced) {
      const v = this.train.v;
      const ph = (this.train.s % 25) / 25;
      camY += Math.max(0, 1 - ph * 20) * 0.015 * Math.min(1, v / 5) + Math.sin(this.t * 1.7) * 0.01 * Math.min(1, v / 5);
      roll = Math.sin(this.t * 0.9) * 0.003 * Math.min(1, v / 5);
      if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt); pitchJ = (Math.random() - 0.5) * this.shake * 0.05; roll += (Math.random() - 0.5) * this.shake * 0.03; }
    }
    const inset = this.stage.camera?.inset ?? 0;
    path.pos(camX, camY, -inset, cam.position);
    this.world.viewX = camX;
    const targetLook = (this.phase === 'dying' ? Math.max(p.lastGroundY, p.y) : p.grounded ? p.y : p.lastGroundY * 0.55 + p.y * 0.45) + 1.0;
    this.lookY += (targetLook - this.lookY) * Math.min(1, dt * 3.2);
    const dist = Math.abs(z + inset) / Math.cos(THREE.MathUtils.degToRad(C.yawDeg));
    let pitch = Math.atan2(this.lookY + this.lookBias - camY, dist) * 0.85;
    pitch = THREE.MathUtils.clamp(pitch, THREE.MathUtils.degToRad(C.pitchMinDeg), THREE.MathUtils.degToRad(C.pitchMaxDeg));
    this.camPitch += (pitch - this.camPitch) * Math.min(1, dt * 5);
    cam.rotation.set(this.camPitch + pitchJ, -THREE.MathUtils.degToRad(C.yawDeg), roll);
    if (path.curved) { this.tmpQ.setFromAxisAngle(this.upAxis, path.yaw(camX)); cam.quaternion.premultiply(this.tmpQ); }

    this.effects.update(dt);
    this.world.update(dt, this.t, cam, this.character.root.position.clone(), this.wasHidden);
    audio.train(this.train.v, this.train.s, this.phase === 'run' || this.phase === 'dying');
    this.renderer.render(this.scene, cam);
  }
}
