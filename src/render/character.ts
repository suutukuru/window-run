// プレイヤーキャラクター「ハコビ」：ふろしきを背負った配達人。プリミティブから組み立てる。
import * as THREE from 'three';
import { makeOutlineMaterial } from './materials';
import { makeFuroshikiTexture, makeToonGradient } from './textures';

export interface CharacterDef {
  id: string;
  colors: { jacket: number; pants: number; scarf: number; skin: number; cap: number; shoe: number };
}

export const HAKOBI: CharacterDef = {
  id: 'hakobi',
  colors: { jacket: 0xff5a36, pants: 0x1f3b5c, scarf: 0xffd34d, skin: 0xffd9b8, cap: 0x1f3b5c, shoe: 0xfff4e0 },
};

interface Part { mesh: THREE.Mesh; outline?: THREE.Mesh; xray: THREE.Mesh }

export class Character {
  root = new THREE.Group();
  body = new THREE.Group();
  private parts: Part[] = [];
  private legL!: THREE.Group; private legR!: THREE.Group;
  private armL!: THREE.Group; private armR!: THREE.Group;
  private head!: THREE.Group; private torso!: THREE.Group;
  private bundle!: THREE.Group; private canopy!: THREE.Group;
  private scarf: THREE.Mesh[] = [];
  private scarfPts: THREE.Vector3[] = [];
  private gradient = makeToonGradient();
  private xrayMat: THREE.MeshBasicMaterial;
  private outlineMat: THREE.Material;
  private furoshiki = makeFuroshikiTexture();
  phase = 0;
  flip = 0;
  squash = 0;
  canopyOpen = 0;
  tumble = 0;

  constructor(def: CharacterDef = HAKOBI, public scale = 1.25) {
    this.xrayMat = new THREE.MeshBasicMaterial({ color: 0xfff4e0, depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: false });
    this.outlineMat = makeOutlineMaterial(0x161a22, 0.022);
    this.root.add(this.body);
    this.body.scale.setScalar(scale);
    const c = def.colors;
    const toon = (color: number, map?: THREE.Texture) => new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, map: map ?? null });
    const mJacket = toon(c.jacket), mPants = toon(c.pants), mSkin = toon(c.skin), mCap = toon(c.cap), mShoe = toon(c.shoe);
    const mScarf = toon(c.scarf), mDark = new THREE.MeshBasicMaterial({ color: 0x14161c }), mWhite = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const mFuro = toon(0xffffff, this.furoshiki);

    // 胴体
    this.torso = new THREE.Group(); this.torso.position.y = 0.62; this.body.add(this.torso);
    this.add(this.torso, new THREE.CapsuleGeometry(0.22, 0.22, 6, 12), mJacket, [0, 0.2, 0]);
    // 腰
    this.add(this.torso, new THREE.SphereGeometry(0.2, 12, 8), mPants, [0, 0.0, 0], [1, 0.6, 0.9]);
    // 頭
    this.head = new THREE.Group(); this.head.position.y = 0.72; this.torso.add(this.head);
    this.add(this.head, new THREE.SphereGeometry(0.3, 20, 14), mSkin, [0, 0.0, 0]);
    // 帽子
    this.add(this.head, new THREE.SphereGeometry(0.315, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), mCap, [0, 0.03, -0.01]);
    this.add(this.head, new THREE.CylinderGeometry(0.2, 0.22, 0.04, 16, 1, false, -Math.PI * 0.5, Math.PI), mCap, [0, 0.05, 0.2], [1.2, 1, 1.4]);
    // 目
    for (const sx of [-1, 1]) {
      this.add(this.head, new THREE.SphereGeometry(0.055, 10, 8), mDark, [sx * 0.11, -0.07, 0.262], [0.8, 1.25, 0.5], false);
      this.add(this.head, new THREE.SphereGeometry(0.018, 6, 6), mWhite, [sx * 0.11 + 0.015, -0.04, 0.29], [1, 1, 0.5], false);
    }
    // ほっぺ
    const mCheek = new THREE.MeshBasicMaterial({ color: 0xff9a8a });
    for (const sx of [-1, 1]) this.add(this.head, new THREE.SphereGeometry(0.04, 8, 6), mCheek, [sx * 0.19, -0.13, 0.21], [1, 0.6, 0.4], false);

    // 腕
    const mkArm = (sx: number) => {
      const g = new THREE.Group(); g.position.set(sx * 0.27, 0.36, 0); this.torso.add(g);
      this.add(g, new THREE.CapsuleGeometry(0.075, 0.24, 4, 8), mJacket, [0, -0.15, 0]);
      this.add(g, new THREE.SphereGeometry(0.08, 10, 8), mSkin, [0, -0.33, 0]);
      return g;
    };
    this.armL = mkArm(-1); this.armR = mkArm(1);
    // 脚
    const mkLeg = (sx: number) => {
      const g = new THREE.Group(); g.position.set(sx * 0.11, 0.55, 0); this.body.add(g);
      this.add(g, new THREE.CapsuleGeometry(0.085, 0.26, 4, 8), mPants, [0, -0.2, 0]);
      this.add(g, new THREE.CapsuleGeometry(0.09, 0.12, 4, 8), mShoe, [0, -0.47, 0.05], [1, 0.75, 1], true, [Math.PI / 2, 0, 0]);
      return g;
    };
    this.legL = mkLeg(-1); this.legR = mkLeg(1);

    // ふろしき包み（背中）
    this.bundle = new THREE.Group(); this.bundle.position.set(0, 0.25, -0.28); this.torso.add(this.bundle);
    this.add(this.bundle, new THREE.SphereGeometry(0.27, 14, 10), mFuro, [0, 0, 0], [1.05, 0.9, 0.8]);
    this.add(this.bundle, new THREE.SphereGeometry(0.08, 8, 6), mFuro, [0, 0.24, 0.05], [1.4, 0.8, 0.8]);
    // 胸の結び目
    this.add(this.torso, new THREE.SphereGeometry(0.06, 8, 6), mFuro, [0, 0.38, 0.2], [1.3, 0.8, 0.7]);

    // 滑空用のふろしきパラシュート
    this.canopy = new THREE.Group(); this.canopy.position.set(0, 1.55, 0); this.torso.add(this.canopy);
    const dome = this.add(this.canopy, new THREE.SphereGeometry(0.95, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), mFuro, [0, -0.25, 0], [1.25, 0.6, 0.9]);
    (dome.mesh.material as THREE.MeshToonMaterial).side = THREE.DoubleSide;
    const lineMat = new THREE.LineBasicMaterial({ color: 0x14161c });
    const pts: number[] = [];
    for (const [x, z] of [[-0.9, 0.4], [0.9, 0.4], [-0.9, -0.4], [0.9, -0.4]]) pts.push(x * 1.1, 0.0, z, Math.sign(x) * 0.25, -1.1, 0);
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.canopy.add(new THREE.LineSegments(lg, lineMat));
    this.canopy.scale.setScalar(0.001);

    // マフラー（後ろにたなびく）
    for (let i = 0; i < 7; i++) {
      const w = 0.16 - i * 0.012;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, w, 0.2), mScarf);
      this.root.add(m); this.scarf.push(m);
      const o = new THREE.Mesh(m.geometry, this.outlineMat); m.add(o);
      this.scarfPts.push(new THREE.Vector3());
    }
    this.add(this.torso, new THREE.TorusGeometry(0.17, 0.06, 8, 16), mScarf, [0, 0.48, 0], [1, 1, 1], true, [Math.PI / 2, 0, 0]);
  }

  private add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, pos: number[], scl: number[] = [1, 1, 1], outline = true, rot: number[] = [0, 0, 0]) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]); mesh.scale.set(scl[0], scl[1], scl[2]); mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.renderOrder = 2;
    parent.add(mesh);
    let ol: THREE.Mesh | undefined;
    if (outline) { ol = new THREE.Mesh(geo, this.outlineMat); ol.renderOrder = 2; mesh.add(ol); }
    const xr = new THREE.Mesh(geo, this.xrayMat); xr.renderOrder = 1; mesh.add(xr);
    const part = { mesh, outline: ol, xray: xr };
    this.parts.push(part);
    return part;
  }

  setXray(on: boolean, color?: number) {
    for (const p of this.parts) p.xray.visible = on;
    if (color !== undefined) this.xrayMat.color.setHex(color);
  }

  /** speed: m/s, grounded, vy, gliding, jumpEvent */
  animate(dt: number, st: { speed: number; grounded: boolean; vy: number; gliding: boolean; jumpEvent: number; landed: number; dead: boolean; bonk: number }, reduced: boolean) {
    const run = Math.min(1, st.speed / 6);
    if (st.grounded) this.phase += dt * (6 + st.speed * 1.25);
    if (st.jumpEvent === 2) this.flip = 1;
    if (st.landed > 4) this.squash = Math.min(1, st.landed / 18);
    this.flip = Math.max(0, this.flip - dt * 2.8);
    this.squash = Math.max(0, this.squash - dt * 5);
    this.canopyOpen += ((st.gliding ? 1 : 0) - this.canopyOpen) * Math.min(1, dt * (st.gliding ? 14 : 8));
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    let legA = 0, armA = 0, lean = 0, bob = 0;
    if (st.dead) {
      this.tumble += dt * 9;
      this.body.rotation.z = -this.tumble; legA = 0.8; armA = 2.5;
    } else if (st.grounded) {
      legA = s * 0.9 * run; armA = -s * 0.8 * run; lean = 0.18 * run; bob = Math.abs(c) * 0.06 * run;
      this.body.rotation.z = 0; this.tumble = 0;
    } else {
      const up = st.vy > 0;
      legA = up ? 0.7 : -0.3; armA = up ? -2.6 : -1.2; lean = 0.08;
      if (st.gliding) { armA = -2.9; legA = 0.25 + Math.sin(this.phase * 0.5) * 0.1; this.phase += dt * 8; }
      this.body.rotation.z = 0;
    }
    if (st.bonk > 0) lean = -0.35;
    this.legL.rotation.x = legA; this.legR.rotation.x = st.grounded ? -legA : legA * 0.4 - 0.4;
    this.armL.rotation.x = armA; this.armR.rotation.x = st.grounded ? -armA : armA;
    this.armL.rotation.z = st.gliding ? 0.35 : 0.08; this.armR.rotation.z = st.gliding ? -0.35 : -0.08;
    this.torso.rotation.x = lean;
    // ダブルジャンプの前方宙返り
    const f = this.flip;
    this.body.rotation.x = f > 0 ? (1 - f) * Math.PI * 2 * (reduced ? 0 : 1) : 0;
    const sq = this.squash;
    this.body.scale.set(this.scale * (1 + sq * 0.25), this.scale * (1 - sq * 0.3), this.scale * (1 + sq * 0.25));
    this.body.position.y = bob;
    this.head.rotation.z = st.grounded ? s * 0.05 * run : 0;
    const co = Math.max(0.001, this.canopyOpen);
    this.canopy.scale.set(co, co, co);
    this.canopy.rotation.z = Math.sin(this.phase * 0.7) * 0.08;
    this.bundle.scale.setScalar(1 - this.canopyOpen * 0.7);
    this.bundle.visible = this.canopyOpen < 0.95;
  }

  /** マフラーの追従（ワールド座標で遅れて追いかける） */
  updateScarf(dt: number, worldVel: THREE.Vector3) {
    const anchor = new THREE.Vector3(0, 1.12, -0.12).multiplyScalar(this.scale);
    this.root.updateMatrixWorld();
    const neck = this.torso.localToWorld(new THREE.Vector3(0, 0.48, -0.15));
    this.root.worldToLocal(neck);
    void anchor;
    const seg = 0.17 * this.scale;
    const t = performance.now() / 1000;
    let prev = neck;
    for (let i = 0; i < this.scarf.length; i++) {
      const p = this.scarfPts[i];
      // 後ろ（-x：進行方向の逆）へ流す。速度に応じて水平に
      const back = new THREE.Vector3(Math.sin(t * 6 + i) * 0.15, -0.25 + Math.sin(t * 9 + i * 0.9) * 0.18, -1);
      const sp = Math.min(1, worldVel.length() / 6);
      back.y -= (1 - sp) * 0.8;
      back.y += -worldVel.y * 0.04;
      back.normalize().multiplyScalar(seg);
      const target = prev.clone().add(back);
      p.lerp(target, Math.min(1, dt * 30));
      p.sub(prev).setLength(seg).add(prev);
      const m = this.scarf[i];
      m.position.copy(prev).add(p).multiplyScalar(0.5);
      m.lookAt(this.root.localToWorld(p.clone()));
      prev = p.clone();
    }
  }
}
