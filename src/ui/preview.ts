// キャラクター画面のターンテーブル表示（小さな別レンダラー）
import * as THREE from 'three';
import { Character } from '../render/character';
import type { Avatar } from '../render/avatar';
import { makeAvatar } from '../render/avatars';

export class CharacterPreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private ch: Avatar = new Character(undefined, 1);
  private t = 0;
  private raf = 0;
  private alive = true;
  /** 表示するキャラを差し替える（VRM は読み込み完了後に入れ替わる） */
  async setAvatar(id: string, onLoading?: (on: boolean) => void) {
    onLoading?.(true);
    try {
      const av = await makeAvatar(id, 1);
      if (!this.alive) { av.dispose?.(); return; }
      this.scene.remove(this.ch.root); this.ch.dispose?.();
      this.ch = av; this.scene.add(av.root); av.setXray(false); av.setLookTarget?.(this.cam);
    } finally { onLoading?.(false); }
  }
  constructor(private host: HTMLElement) {
    const canvas = document.createElement('canvas');
    host.appendChild(canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x403a40, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(2, 4, 3); this.scene.add(d);
    this.scene.add(this.ch.root);
    this.ch.setXray(false);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
    floor.rotation.x = -Math.PI / 2; this.scene.add(floor);
    this.cam.position.set(0, 1.25, 5.2); this.cam.lookAt(0, 0.95, 0);
    let last = performance.now();
    const loop = () => {
      if (!this.alive) return;
      const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
      this.t += dt;
      this.resize();
      const glide = (this.t % 6) > 4.2;
      this.ch.root.rotation.y = this.t * 0.6;
      this.ch.root.position.y = glide ? 0.35 + Math.sin(this.t * 3) * 0.05 : 0;
      this.ch.animate(dt, { speed: glide ? 0 : 5, grounded: !glide, vy: glide ? -1 : 0, gliding: glide, jumpEvent: 0, landed: 0, dead: false, bonk: 0 }, false);
      this.ch.updateScarf(dt, new THREE.Vector3(glide ? 0 : 4, glide ? -2 : 0, 0));
      this.renderer.render(this.scene, this.cam);
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    const c = this.renderer.domElement;
    if (c.width !== Math.floor(w * this.renderer.getPixelRatio())) { this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  }
  dispose() {
    this.alive = false; cancelAnimationFrame(this.raf);
    this.ch.dispose?.();
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}
