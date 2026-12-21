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
  private phase = 0; private flip = 0; private squash = 0;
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
  private rot(n: VRMHumanBoneName, x: number, y: number, z: number) { const b = this.bone(n); if (b) b.rotation.set(x, y, z); }

  setLookTarget(o: THREE.Object3D | null) { this.lookTarget = o; }

  animate(dt: number, st: AnimState, reduced: boolean) {
    const run = Math.min(1, st.speed / 6);
    if (st.grounded) this.phase += dt * (6 + st.speed * 1.25);
    if (st.jumpEvent === 2) this.flip = 1;
    if (st.landed > 4) this.squash = Math.min(1, st.landed / 18);
    this.flip = Math.max(0, this.flip - dt * 2.8);
    this.squash = Math.max(0, this.squash - dt * 5);
    this.canopyOpen += ((st.gliding ? 1 : 0) - this.canopyOpen) * Math.min(1, dt * (st.gliding ? 14 : 8));
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    const ARM_DOWN = 1.25;
    let lean = 0, bob = 0;
    if (st.dead) {
      this.tumble += dt * 9;
      this.body.rotation.z = -this.tumble;
      this.rot('leftUpperArm', 0, 0, 0.9); this.rot('rightUpperArm', 0, 0, -0.9);
      this.rot('leftUpperLeg', -0.6, 0, 0); this.rot('rightUpperLeg', -0.3, 0, 0);
      this.rot('leftLowerLeg', 0.8, 0, 0); this.rot('rightLowerLeg', 0.5, 0, 0);
      this.rot('leftLowerArm', 0, 0, 0); this.rot('rightLowerArm', 0, 0, 0);
    } else if (st.grounded) {
      this.body.rotation.z = 0; this.tumble = 0;
      // 走り：脚は前後、ひざは後ろへ曲がる、腕は脚と逆に振る
      const a = s * 0.85 * run;
      this.rot('leftUpperLeg', -a - 0.05 * run, 0, 0); this.rot('rightUpperLeg', a - 0.05 * run, 0, 0);
      this.rot('leftLowerLeg', Math.max(0, -Math.sin(this.phase - 1.2)) * 1.3 * run + 0.05, 0, 0);
      this.rot('rightLowerLeg', Math.max(0, Math.sin(this.phase - 1.2)) * 1.3 * run + 0.05, 0, 0);
      this.rot('leftUpperArm', a * 0.9, 0, -ARM_DOWN); this.rot('rightUpperArm', -a * 0.9, 0, ARM_DOWN);
      this.rot('leftLowerArm', 0, -0.9 * run - 0.15, 0); this.rot('rightLowerArm', 0, 0.9 * run + 0.15, 0);
      lean = 0.22 * run; bob = Math.abs(c) * 0.06 * run * this.scale;
    } else if (st.gliding) {
      this.body.rotation.z = 0;
      // 滑空：両手を上げてふろしきを持つ、脚は少し後ろ
      this.rot('leftUpperArm', 0, 0, 1.15); this.rot('rightUpperArm', 0, 0, -1.15);
      this.rot('leftLowerArm', 0, 0, 0.2); this.rot('rightLowerArm', 0, 0, -0.2);
      const sw = Math.sin(this.phase * 0.5) * 0.12; this.phase += dt * 8;
      this.rot('leftUpperLeg', 0.15 + sw, 0, 0); this.rot('rightUpperLeg', 0.3 - sw, 0, 0);
      this.rot('leftLowerLeg', 0.4, 0, 0); this.rot('rightLowerLeg', 0.5, 0, 0);
      lean = 0.05;
    } else {
      this.body.rotation.z = 0;
      const up = st.vy > 0;
      // ジャンプ：上昇中はひざを抱えて両手を上へ、下降中は脚を伸ばして着地の構え
      this.rot('leftUpperLeg', up ? -0.9 : -0.3, 0, 0); this.rot('rightUpperLeg', up ? -0.2 : 0.1, 0, 0);
      this.rot('leftLowerLeg', up ? 1.3 : 0.5, 0, 0); this.rot('rightLowerLeg', up ? 0.6 : 0.3, 0, 0);
      this.rot('leftUpperArm', up ? -0.6 : 0.2, 0, up ? 0.3 : -0.6); this.rot('rightUpperArm', up ? -0.6 : 0.2, 0, up ? -0.3 : 0.6);
      this.rot('leftLowerArm', 0, -0.4, 0); this.rot('rightLowerArm', 0, 0.4, 0);
      lean = 0.1;
    }
    if (st.bonk > 0) lean = -0.35;
    this.rot('spine', lean * 0.6, 0, 0);
    this.rot('chest', lean * 0.4, st.grounded ? -s * 0.12 * run : 0, 0);
    this.rot('hips', 0, st.grounded ? s * 0.12 * run : 0, 0);
    this.rot('head', -lean * 0.5, 0, 0);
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
