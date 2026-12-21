// VRM モデル（VRoid など）をプレイヤーキャラとして動かす。
// 走り・ジャンプ・二段ジャンプの宙返り・滑空・ミスの動きを、VRM の標準ボーンを回して付ける（モデルごとの調整なし）
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils, VRMHumanBoneName } from '@pixiv/three-vrm';
import type { Avatar, AnimState } from './avatar';
import * as TX from './textures';

export async function createVrmAvatar(buf: ArrayBuffer, scale: number): Promise<Avatar> {
  const loader = new GLTFLoader();
  loader.register(p => new VRMLoaderPlugin(p));
  const gltf = await loader.parseAsync(buf.slice(0), '');
  const vrm = gltf.userData.vrm as VRM;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm); // VRM0 は -Z 向きなので +Z 向きに
  return new VrmAvatar(vrm, scale);
}

class VrmAvatar implements Avatar {
  root = new THREE.Group();
  private body = new THREE.Group();   // 宙返り・つぶれ用（腰の高さが回転中心）
  private holder = new THREE.Group();
  tumble = 0;
  canopyOpen = 0;
  private phase = 0; private flip = 0; private squash = 0; private airT = 0;
  private blinkT = 2; private hipsY = 0.9; private height = 1.6;
  private xrayMat = new THREE.MeshBasicMaterial({ color: 0xfff4e0, depthFunc: THREE.GreaterDepth, depthWrite: false });
  private xrays: THREE.Object3D[] = [];
  private canopy = new THREE.Group();
  private lastPos = new THREE.Vector3(); private first = true;
  private lookObj = new THREE.Object3D();
  private lookTarget: THREE.Object3D | null = null;

  constructor(private vrm: VRM, public scale: number) {
    // 大きさをそろえる（頭のてっぺんまで 1.75m × scale）
    vrm.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(vrm.scene);
    this.height = Math.max(0.5, box.max.y - box.min.y);
    const k = 1.75 * scale / this.height;
    const hips = vrm.humanoid.getNormalizedBoneNode('hips');
    this.hipsY = (hips ? hips.getWorldPosition(new THREE.Vector3()).y : this.height * 0.55) * k;
    this.root.add(this.body);
    this.body.position.y = this.hipsY;
    this.body.add(this.holder);
    this.holder.position.y = -this.hipsY;
    this.holder.scale.setScalar(k);
    this.holder.add(vrm.scene);
    const meshes: THREE.Mesh[] = [];
    vrm.scene.traverse(o => { o.frustumCulled = false; if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const o of meshes) {
      o.renderOrder = 2;
      // 建物の陰に入ったときのシルエット（同じ骨を共有する複製）
      const x = o.clone() as THREE.Mesh;
      x.material = this.xrayMat; x.renderOrder = 1; x.frustumCulled = false; x.visible = false;
      o.parent!.add(x);
      this.xrays.push(x);
    }
    // 滑空用のふろしきパラシュート（両手で持って頭上に）
    const furo = TX.makeFuroshikiTexture();
    const mFuro = new THREE.MeshToonMaterial({ color: 0xffffff, map: furo, side: THREE.DoubleSide });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), mFuro);
    dome.scale.set(1.25, 0.6, 0.9); dome.position.y = -0.25;
    this.canopy.add(dome);
    const pts: number[] = [];
    for (const [x, z] of [[-0.9, 0.4], [0.9, 0.4], [-0.9, -0.4], [0.9, -0.4]]) pts.push(x * 1.1, 0.0, z, Math.sign(x) * 0.3, -0.75, 0);
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.canopy.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x14161c })));
    this.canopy.position.y = 1.75 * scale + 0.55 * scale;
    this.canopy.scale.setScalar(0.001);
    this.body.add(this.canopy);
    this.canopy.position.y -= this.hipsY;
    if (vrm.lookAt) vrm.lookAt.target = this.lookObj;
  }

  private bone(n: VRMHumanBoneName) { return this.vrm.humanoid.getNormalizedBoneNode(n); }
  /** 目標の姿勢（毎フレームなめらかに寄せる） */
  private tgt = new Map<VRMHumanBoneName, [number, number, number]>();
  private rot(n: VRMHumanBoneName, x: number, y: number, z: number) { this.tgt.set(n, [x, y, z]); }
  /** VRM0 は正規化ボーンの前後・左右が逆（x と z の回転を反転） */
  private get v0() { return this.vrm.meta?.metaVersion === '0' ? -1 : 1; }
  private blend(k: number) {
    const f = this.v0;
    for (const [n, [x0, y, z0]] of this.tgt) {
      const x = x0 * f, z = z0 * f;
      const b = this.bone(n); if (!b) continue;
      const r = b.rotation;
      r.set(r.x + (x - r.x) * k, r.y + (y - r.y) * k, r.z + (z - r.z) * k);
    }
  }
  /** 手をにぎる（a=0 で開く） */
  private fist(a: number) {
    for (const side of ['left', 'right'] as const) {
      const sg = side === 'left' ? -1 : 1;
      for (const f of ['Index', 'Middle', 'Ring', 'Little'] as const)
        for (const seg of ['Proximal', 'Intermediate', 'Distal'] as const)
          this.rot(`${side}${f}${seg}` as VRMHumanBoneName, 0, 0, sg * a * (seg === 'Proximal' ? 1.1 : 1.25));
      this.rot(`${side}ThumbProximal` as VRMHumanBoneName, 0, -sg * a * 0.35, 0);
      this.rot(`${side}ThumbDistal` as VRMHumanBoneName, 0, -sg * a * 0.6, 0);
    }
  }
  /** 腕：fwd=前へ振る量、el=ひじの曲げ、down=下ろす量、out=横へ開く */
  private arm(side: 'left' | 'right', fwd: number, el: number, down = 1.3, twist = 0) {
    const sg = side === 'left' ? 1 : -1;
    this.rot(`${side}UpperArm`, -fwd, -sg * twist, -sg * down);
    this.rot(`${side}LowerArm`, 0, -sg * el, 0);
    this.rot(`${side}Hand`, 0, 0, 0);
  }
  /** 脚：fwd=もも上げ量、knee=ひざの曲げ、foot=つま先を下げる */
  private leg(side: 'left' | 'right', fwd: number, knee: number, foot = 0, out = 0) {
    const sg = side === 'left' ? 1 : -1;
    this.rot(`${side}UpperLeg`, -fwd, 0, sg * out);
    this.rot(`${side}LowerLeg`, knee, 0, 0);
    this.rot(`${side}Foot`, foot, 0, 0);
  }

  setLookTarget(o: THREE.Object3D | null) { this.lookTarget = o; }

  animate(dt: number, st: AnimState, reduced: boolean) {
    const run = Math.min(1, st.speed / 6);
    // 歩幅は大きく、回転数は控えめに（ばたばたしない）
    this.phase += dt * (st.grounded ? 6.5 + Math.min(st.speed, 14) * 0.75 : 6);
    if (st.jumpEvent === 2) this.flip = 1;
    if (st.jumpEvent) this.airT = 0;
    this.airT += dt;
    if (st.landed > 4) this.squash = Math.min(1, st.landed / 18);
    this.flip = Math.max(0, this.flip - dt * 2.8);
    this.squash = Math.max(0, this.squash - dt * 5);
    this.canopyOpen += ((st.gliding ? 1 : 0) - this.canopyOpen) * Math.min(1, dt * (st.gliding ? 14 : 8));
    const ph = this.phase, s = Math.sin(ph);
    let lean = 0, bob = 0, twist = 0, rate = 14;
    if (st.dead) {
      this.tumble += dt * 9;
      this.body.rotation.z = -this.tumble;
      this.arm('left', 0.4, 0.3, 0.5); this.arm('right', -0.3, 0.3, 0.5);
      this.leg('left', 0.6, 0.8); this.leg('right', 0.2, 0.5);
      this.fist(0.2);
      rate = 20;
    } else if (st.grounded) {
      this.body.rotation.z = 0; this.tumble = 0;
      // スプリント：前傾、ひじ90°で腕を大きく振る、もも上げ＋後ろへのけり上げ
      const bump = (x: number) => Math.pow(0.5 + 0.5 * Math.cos(x), 1.5);
      for (const [side, p] of [['left', ph], ['right', ph + Math.PI]] as const) {
        const sp = Math.sin(p);
        const fwd = (0.32 + 0.9 * sp) * run;            // -0.54〜1.1：後ろへけって前で高く
        const knee = (0.3 + 1.45 * bump(p - 0.2)) * run + 0.05; // 振り出しでかかとをお尻へ
        const foot = (0.45 * bump(p + 1.3) - 0.12) * run;  // けり出しでつま先を伸ばす
        this.leg(side, fwd, knee, foot);
        // 腕は反対の脚と同じ向き
        const af = (0.12 - 0.95 * sp) * run;
        this.arm(side, af, 1.35 + 0.35 * Math.max(0, af) + (1 - run) * 0.2, 1.32, 0.15 * run);
      }
      this.fist(0.85 * run + 0.2);
      lean = 0.46 * run;
      twist = s * run;
      // 接地の瞬間に沈み、空中で浮く（1歩ごと）
      bob = (Math.abs(Math.cos(ph)) * 0.075 - 0.035) * run * this.scale;
      rate = 30;
    } else if (st.gliding) {
      this.body.rotation.z = 0;
      // 滑空：両手を上げてふろしきを持つ、脚はそろえて後ろへ流す
      this.rot('leftUpperArm', -0.15, 0, 0.95); this.rot('rightUpperArm', -0.15, 0, -0.95);
      this.rot('leftLowerArm', 0, 0, 0.35); this.rot('rightLowerArm', 0, 0, -0.35);
      const sw = Math.sin(ph * 0.5) * 0.1;
      this.leg('left', -0.15 + sw, 0.5, 0.5); this.leg('right', 0.05 - sw, 0.75, 0.5);
      this.fist(1);
      lean = 0.12;
    } else {
      this.body.rotation.z = 0;
      const up = st.vy > 0.5;
      if (up) {
        // 踏み切り：片ひざを高く、反対の脚は後ろへ伸ばし、腕は大きく前後
        this.leg('left', 1.35, 1.7, 0.2); this.leg('right', -0.45, 0.7, 0.6);
        this.arm('right', 1.5, 0.7, 1.0); this.arm('left', -0.7, 1.1, 1.25);
        lean = 0.22;
      } else {
        // 落下：脚を前後に開いて着地の構え、腕は横に広げてバランス
        const t = Math.min(1, this.airT * 2);
        this.leg('left', 0.9 - 0.3 * t, 1.1, 0); this.leg('right', 0.05, 0.55 + 0.3 * t, 0.3);
        this.arm('left', 0.35, 0.6, 0.55, 0.2); this.arm('right', 0.1, 0.6, 0.6, 0.2);
        lean = 0.12;
      }
      this.fist(0.7);
      rate = 16;
    }
    if (st.bonk > 0) lean = -0.35;
    this.rot('hips', 0.06 * run * (st.grounded ? 1 : 0), -twist * 0.2, 0);
    this.rot('spine', lean * 0.55, twist * 0.12, 0);
    this.rot('chest', lean * 0.35, twist * 0.2, 0);
    this.rot('upperChest', lean * 0.1, 0, 0);
    this.rot('neck', -lean * 0.4, -twist * 0.12, 0);
    this.rot('head', -lean * 0.45, -twist * 0.1, 0);
    this.blend(Math.min(1, dt * rate));
    // 二段ジャンプの前方宙返り
    const f = this.flip;
    this.body.rotation.x = f > 0 ? (1 - f) * Math.PI * 2 * (reduced ? 0 : 1) : 0;
    const sq = this.squash;
    this.body.scale.set(1 + sq * 0.18, 1 - sq * 0.22, 1 + sq * 0.18);
    this.body.position.y = this.hipsY + bob;
    const co = Math.max(0.001, this.canopyOpen);
    this.canopy.scale.setScalar(co * this.scale);
    this.canopy.rotation.z = Math.sin(this.phase * 0.7) * 0.08;
    // まばたき・表情
    const em = this.vrm.expressionManager;
    if (em) {
      this.blinkT -= dt;
      let b = 0;
      if (this.blinkT < 0.12) b = 1 - Math.abs(this.blinkT - 0.06) / 0.06;
      if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 3;
      em.setValue('blink', st.dead ? 0 : Math.max(0, b));
      em.setValue('surprised', st.dead ? 1 : 0);
      em.setValue('happy', st.gliding ? 0.6 : 0);
    }
    // 目線：窓（カメラ）の方
    if (this.lookTarget) this.lookObj.position.copy(this.lookTarget.getWorldPosition(new THREE.Vector3()));
    // 瞬間移動（やり直し）のときは揺れものをリセット
    const wp = this.root.getWorldPosition(new THREE.Vector3());
    if (this.first || wp.distanceTo(this.lastPos) > 4) { this.root.updateMatrixWorld(true); this.vrm.springBoneManager?.reset(); this.first = false; }
    this.lastPos.copy(wp);
    this.vrm.update(Math.min(dt, 1 / 30));
  }

  updateScarf() { /* VRM は揺れもの（髪・服）で表現 */ }

  setXray(on: boolean, color?: number) {
    for (const x of this.xrays) x.visible = on;
    if (color !== undefined) this.xrayMat.color.setHex(color);
  }

  dispose() {
    VRMUtils.deepDispose(this.vrm.scene);
    this.xrayMat.dispose();
  }
}
