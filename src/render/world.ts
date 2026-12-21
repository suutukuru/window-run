// ステージの3D世界（コースの建物・背景の街・駅・架線柱・空）を組み立てる
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneData, StageData, BuildingData, PlatformData } from '../core/types';
import { CourseIndex, railZ } from '../core/physics';
import { StagePath } from '../core/path';
import { makeBuildingMaterial, BuildingUniforms } from './materials';
import * as TX from './textures';
import { stationById, neighbor } from '../data/stations';

export interface TimePreset {
  skyTop: number; skyHorizon: number; sunColor: number; sunIntensity: number; sunDir: [number, number, number];
  hemiSky: number; hemiGround: number; hemiIntensity: number; fog: number; fogNear: number; fogFar: number; night: number; exposure: number; cloud: number;
}
export const TIME_PRESETS: Record<StageData['timeOfDay'], TimePreset> = {
  morning: { skyTop: 0x5b9be0, skyHorizon: 0xf7dcc0, sunColor: 0xfff0d8, sunIntensity: 3.1, sunDir: [-0.55, 0.6, 0.55], hemiSky: 0xd8e8ff, hemiGround: 0x8a7a6a, hemiIntensity: 0.95, fog: 0xe6dccf, fogNear: 120, fogFar: 700, night: 0, exposure: 1.0, cloud: 0.55 },
  day: { skyTop: 0x3f86d8, skyHorizon: 0xcfe6f7, sunColor: 0xffffff, sunIntensity: 2.8, sunDir: [0.2, 0.85, 0.4], hemiSky: 0xdfeeff, hemiGround: 0x847a70, hemiIntensity: 1.2, fog: 0xc8dcec, fogNear: 140, fogFar: 750, night: 0, exposure: 1.0, cloud: 0.5 },
  sunset: { skyTop: 0x2e3f78, skyHorizon: 0xff9a5a, sunColor: 0xffa66b, sunIntensity: 2.3, sunDir: [0.75, 0.16, -0.55], hemiSky: 0xffc8a0, hemiGround: 0x4a3a4a, hemiIntensity: 1.0, fog: 0xe89a78, fogNear: 100, fogFar: 620, night: 0.4, exposure: 1.05, cloud: 0.65 },
  night: { skyTop: 0x050a1c, skyHorizon: 0x24345c, sunColor: 0x9db4ff, sunIntensity: 0.55, sunDir: [-0.3, 0.7, 0.3], hemiSky: 0x4a5a8a, hemiGround: 0x1a1a24, hemiIntensity: 0.75, fog: 0x1c2846, fogNear: 90, fogFar: 560, night: 1, exposure: 1.15, cloud: 0.25 },
};

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const PALETTE = [0xd8cfc0, 0xbfc2c4, 0xe8e5dc, 0xa8634a, 0x8c6e58, 0xaebfcc, 0xe6dcc0, 0x8d8a86, 0xc9b79c, 0xd4d9de, 0x9fae9a, 0xcfa98c];
const KIND_CODE: Record<string, number> = { station: 1, tower: 2, house: 3 };

export interface Assets {
  shopAtlas: THREE.Texture; adAtlas: THREE.Texture; ticket: THREE.Texture; stamp: THREE.Texture;
  shadow: THREE.Texture; glow: THREE.Texture; arrow: THREE.Texture; ground: THREE.Texture; road: THREE.Texture;
}
let assetsCache: Assets | null = null;
export function getAssets(): Assets {
  if (!assetsCache) assetsCache = {
    shopAtlas: TX.makeShopSignAtlas(), adAtlas: TX.makeAdAtlas(), ticket: TX.makeTicketTexture(), stamp: TX.makeStampTexture(),
    shadow: TX.makeShadowTexture(), glow: TX.makeGlowTexture(), arrow: TX.makeArrowTexture(), ground: TX.makeGroundTexture(), road: TX.makeRoadTexture(),
  };
  return assetsCache;
}

class BoxBatch {
  geos: THREE.BufferGeometry[] = [];
  add(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const g = new THREE.BoxGeometry(Math.max(0.01, x1 - x0), Math.max(0.01, y1 - y0), Math.max(0.01, z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.geos.push(g);
  }
  addGeo(g: THREE.BufferGeometry) { this.geos.push(g); }
  build(mat: THREE.Material, parent: THREE.Object3D) {
    if (!this.geos.length) return null;
    const norm = this.geos.map(g => g.index ? g.toNonIndexed() : g);
    norm.forEach(g => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); });
    const m = new THREE.Mesh(mergeGeometries(norm), mat);
    parent.add(m);
    return m;
  }
}

function atlasPlane(w: number, h: number, cols: number, rows: number, idx: number) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const cx = idx % cols, cy = Math.floor(idx / cols) % rows;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, (cx + u) / cols, 1 - (cy + 1 - v) / rows);
  }
  return g;
}

export class World {
  group = new THREE.Group();
  uniforms: BuildingUniforms = { uNight: { value: 0 }, uTime: { value: 0 } };
  preset: TimePreset;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  private courseBuildings: BuildingData[] = [];
  private courseMesh!: THREE.InstancedMesh;
  private courseParams!: THREE.InstancedBufferAttribute;
  private fades: number[] = [];
  private tickets!: THREE.InstancedMesh;
  private ticketData: { x: number; y: number; z: number; taken: boolean; scale: number }[] = [];
  private stamps: { mesh: THREE.Group; x: number; y: number; z: number; taken: boolean; scale: number }[] = [];
  private movers: { mesh: THREE.Object3D; p: PlatformData }[] = [];
  private markers: THREE.Mesh[] = [];
  path!: StagePath;
  /** カメラのコース上の位置（円周コースでの表示範囲判定用） */
  viewX = 0;
  private disposables: { dispose(): void }[] = [];
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private adMat: THREE.MeshLambertMaterial;
  private shopMat: THREE.MeshLambertMaterial;

  constructor(public stage: StageData, quality: 'low' | 'medium' | 'high', scene?: SceneData) {
    const real = !!stage.realScene;
    const path = this.path = new StagePath(stage);
    const V = new THREE.Vector3();
    const A = getAssets();
    const P = this.preset = TIME_PRESETS[stage.timeOfDay];
    this.uniforms.uNight.value = P.night;
    const L = stage.length;
    const R = rng(stage.seed * 7 + 3);
    const rr = (a: number, b: number) => a + (b - a) * R();

    // ---- 光と空 ----
    this.hemi = new THREE.HemisphereLight(P.hemiSky, P.hemiGround, P.hemiIntensity);
    this.sun = new THREE.DirectionalLight(P.sunColor, P.sunIntensity);
    this.sun.position.set(...P.sunDir).multiplyScalar(100);
    this.group.add(this.hemi, this.sun);

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(P.skyTop) }, hor: { value: new THREE.Color(P.skyHorizon) }, sunDir: { value: new THREE.Vector3(...P.sunDir).normalize() },
        sunCol: { value: new THREE.Color(P.sunColor) }, night: { value: P.night }, cloud: { value: P.cloud }, time: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; uniform float night; uniform float cloud; uniform float time; varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float t = clamp(d.y*1.6, 0.0, 1.0);
          vec3 col = mix(hor, top, pow(t, 0.7));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          col += sunCol * (pow(sd, 400.0) * 3.0 + pow(sd, 12.0) * 0.35) * (1.0 - night*0.6);
          vec2 cp = d.xz / max(d.y, 0.06) * 1.2 + vec2(time*0.01, 0.0);
          float c = smoothstep(0.5, 0.85, fbm(cp)) * cloud * smoothstep(0.02, 0.2, d.y);
          vec3 ccol = mix(vec3(1.0), hor*1.1, 0.35) * (1.0 - night*0.75);
          col = mix(col, ccol, c);
          if (night > 0.6) { float st = step(0.997, h(floor(d.xy*vec2(600.0,300.0)))) * smoothstep(0.1,0.4,d.y); col += vec3(st)*0.8; }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.group.add(this.sky);

    const bmat = makeBuildingMaterial(this.uniforms);
    this.disposables.push(bmat);
    const box = new THREE.BoxGeometry(1, 1, 1);

    // ---- コース上の建物 ----
    this.courseBuildings = stage.buildings;
    const nB = stage.buildings.length;
    this.courseMesh = new THREE.InstancedMesh(box, bmat, nB);
    this.courseParams = new THREE.InstancedBufferAttribute(new Float32Array(nB * 4), 4);
    this.courseParams.setUsage(THREE.DynamicDrawUsage);
    box.setAttribute('aParams', this.courseParams);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    stage.buildings.forEach((b, i) => {
      m4.makeScale(b.x1 - b.x0, b.h, b.z1 - b.z0).setPosition((b.x0 + b.x1) / 2, b.h / 2, (b.z0 + b.z1) / 2);
      this.courseMesh.setMatrixAt(i, m4);
      const kc = b.kind === 'station' ? 0xe9e4da : PALETTE[b.style % PALETTE.length];
      this.courseMesh.setColorAt(i, col.setHex(kc));
      this.courseParams.setXYZW(i, (b.style * 0.137 + i * 0.071) % 1, b.style, 1, KIND_CODE[b.kind ?? ''] ?? 0);
      this.fades.push(1);
    });
    this.group.add(this.courseMesh);

    // ---- 背景の街（シード生成）----
    const bg: { x0: number; x1: number; z0: number; z1: number; h: number; kind: number; color: number; style: number }[] = [];
    const sk = stage.skyline;
    let z = real ? -1e9 : -48;
    while (z > -560) {
      const depth = z > -120 ? rr(10, 20) : rr(18, 34);
      const far = Math.min(1, (-z - 48) / 400);
      let x = -260 + rr(0, 10);
      while (x < L + 320) {
        const w = rr(8, 22) * (1 + far * 0.8);
        let h = rr(8, 26) + far * rr(0, 30);
        let kind = R() < 0.08 ? 3 : 0;
        if (kind === 3) h = rr(6, 9);
        if (sk.cluster) {
          const dx = (x - sk.clusterX) / 160, dz = (z + 280) / 140;
          const k = Math.exp(-(dx * dx + dz * dz));
          if (k > 0.15 && R() < k) { h = Math.max(h, sk.clusterHeight * (0.4 + 0.6 * R()) * k); kind = 2; }
        }
        if (R() > 0.06) bg.push({ x0: x, x1: x + w, z0: z - depth, z1: z, h, kind, color: kind === 2 ? 0x9fb3c6 : PALETTE[Math.floor(R() * PALETTE.length)], style: Math.floor(R() * 12) });
        x += w + (R() < 0.3 ? rr(4, 9) : rr(0, 1.5));
      }
      z -= depth + (R() < 0.35 ? rr(8, 14) : rr(1, 3));
    }
    // 小さな建物（コースの下・手前の空き地）
    if (!real) for (let x = -200; x < L + 200; x += rr(8, 16)) {
      const zz = -40 - rr(0, 4);
      bg.push({ x0: x, x1: x + rr(6, 12), z0: zz - 6, z1: zz, h: rr(4, 7), kind: 3, color: PALETTE[Math.floor(R() * PALETTE.length)], style: Math.floor(R() * 12) });
    }
    const bgBox = new THREE.BoxGeometry(1, 1, 1);
    const bgParams = new THREE.InstancedBufferAttribute(new Float32Array(bg.length * 4), 4);
    bgBox.setAttribute('aParams', bgParams);
    const bgMesh = new THREE.InstancedMesh(bgBox, bmat, bg.length);
    bg.forEach((b, i) => {
      m4.makeScale(b.x1 - b.x0, b.h, b.z1 - b.z0).setPosition((b.x0 + b.x1) / 2, b.h / 2, (b.z0 + b.z1) / 2);
      bgMesh.setMatrixAt(i, m4); bgMesh.setColorAt(i, col.setHex(b.color));
      bgParams.setXYZW(i, R(), b.style, 1, b.kind);
    });
    this.group.add(bgMesh);
    this.disposables.push(bgBox, box);

    // ---- 屋上設備 ----
    const roofBatch = new BoxBatch(), tankBatch = new BoxBatch();
    const roofDeco = (b: { x0: number; x1: number; z0: number; z1: number; h: number }, zmax: number, count: number) => {
      for (let k = 0; k < count; k++) {
        const w = rr(1, 2.4), d = rr(1, 2), hh = rr(0.6, 1.4);
        const x = rr(b.x0 + 0.6, b.x1 - 0.6 - w), zz = rr(b.z0 + 0.6, Math.min(b.z1, zmax) - 0.6 - d);
        if (zz + d > zmax || x < b.x0) continue;
        if (R() < 0.25) { const cyl = new THREE.CylinderGeometry(0.8, 0.8, 1.8, 10); cyl.translate(x + 0.8, b.h + 0.9 + 1.2, zz + 0.8); tankBatch.addGeo(cyl); roofBatch.add(x + 0.1, x + 1.5, b.h, b.h + 1.2, zz + 0.1, zz + 1.5); }
        else roofBatch.add(x, x + w, b.h, b.h + hh, zz, zz + d);
      }
    };
    for (const b of bg) if (b.z1 > -200 && b.kind !== 2 && R() < 0.7) roofDeco(b, b.z1, Math.floor(rr(1, 4)));
    for (const b of stage.buildings) if (!b.plain && b.kind !== 'station') {
      const zr = railZ(stage.rail, (b.x0 + b.x1) / 2);
      roofDeco(b, zr - 2.2, Math.floor(rr(1, 3)));
    }
    const mRoof = new THREE.MeshLambertMaterial({ color: 0xa9aaa6 });
    const mTank = new THREE.MeshLambertMaterial({ color: 0xdfe6ea });
    roofBatch.build(mRoof, this.group); tankBatch.build(mTank, this.group);
    this.disposables.push(mRoof, mTank);

    // ---- 足場オブジェクト ----
    const bubbles: THREE.BufferGeometry[] = [], glassSteps: THREE.BufferGeometry[] = [];
    const metal = new BoxBatch(), concrete = new BoxBatch(), glass = new BoxBatch(), ads: THREE.BufferGeometry[] = [], vents = new BoxBatch(), accent = new BoxBatch();
    for (const p of stage.platforms) {
      const zc = railZ(stage.rail, (p.x0 + p.x1) / 2);
      const w = p.x1 - p.x0;
      switch (p.type) {
        case 'ledge': {
          concrete.add(p.x0, p.x1, p.y - 0.32, p.y, zc - 1.2, zc + 1.4);
          glass.add(p.x0 + 0.05, p.x1 - 0.05, p.y - 1.25, p.y - 0.32, zc + 1.3, zc + 1.4);
          metal.add(p.x0, p.x1, p.y - 1.3, p.y - 1.2, zc + 1.28, zc + 1.42);
          for (let x = p.x0 + 0.2; x < p.x1; x += 1.6) metal.add(x, x + 0.06, p.y - 1.25, p.y - 0.32, zc + 1.33, zc + 1.4);
          // ベランダの窓（奥）
          break;
        }
        case 'sign': {
          const bh = p.y - (p.bottom ?? p.y - 2.5);
          metal.add(p.x0 - 0.08, p.x1 + 0.08, p.y - 0.12, p.y, zc - 0.25, zc + 0.25);
          metal.add(p.x0 - 0.08, p.x1 + 0.08, p.y - bh - 0.1, p.y - bh, zc - 0.2, zc + 0.2);
          concrete.add(p.x0, p.x1, p.y - bh, p.y - 0.12, zc - 0.18, zc + 0.12);
          const ad = atlasPlane(w - 0.1, bh - 0.2, 4, 4, p.style ?? 0);
          ad.translate((p.x0 + p.x1) / 2, p.y - bh / 2 - 0.06, zc + 0.13);
          ads.push(ad);
          for (const px of [p.x0 + w * 0.22, p.x1 - w * 0.22]) metal.add(px - 0.12, px + 0.12, 0, p.y - bh, zc - 0.12, zc + 0.12);
          break;
        }
        case 'walkway': {
          concrete.add(p.x0, p.x1, p.y - 0.35, p.y, zc - 1.3, zc + 1.3);
          concrete.add(p.x0, p.x1, p.y - 3.0, p.y - 2.7, zc - 1.3, zc + 1.3);
          glass.add(p.x0, p.x1, p.y - 2.7, p.y - 0.35, zc + 1.15, zc + 1.25);
          for (let x = p.x0; x <= p.x1; x += 2.5) metal.add(x - 0.06, x + 0.06, p.y - 2.7, p.y - 0.35, zc + 1.2, zc + 1.32);
          break;
        }
        case 'vent': {
          vents.add(p.x0, p.x1, p.bottom ?? 0, p.y, zc - 0.9, zc + 0.9);
          metal.add(p.x0 - 0.04, p.x1 + 0.04, p.y - 0.06, p.y, zc - 0.94, zc + 0.94);
          const fan = new THREE.CircleGeometry(Math.min(0.36, (p.y - (p.bottom ?? 0)) * 0.36), 16);
          fan.translate((p.x0 + p.x1) / 2, ((p.bottom ?? 0) + p.y) / 2, zc + 0.91);
          metal.addGeo(fan);
          break;
        }
        case 'tank': {
          const r = w / 2;
          const cyl = new THREE.CylinderGeometry(r, r, 1.2, 14); cyl.translate((p.x0 + p.x1) / 2, p.y - 0.6, zc);
          accent.addGeo(cyl);
          for (const [dx, dz] of [[-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, r * 0.7]])
            metal.add((p.x0 + p.x1) / 2 + dx - 0.06, (p.x0 + p.x1) / 2 + dx + 0.06, p.bottom ?? 0, p.y - 1.2, zc + dz - 0.06, zc + dz + 0.06);
          break;
        }
        case 'bubble': {
          // シャボン足場（架空の補助足場：半透明の浮かぶ円盤）
          const r = w / 2;
          path.pos((p.x0 + p.x1) / 2, p.y, zc, V);
          if (p.solid) {
            // ガラスの階段（中身の詰まった段）
            const hgt = p.y - (p.bottom ?? 0);
            const bx = new THREE.BoxGeometry(w, hgt, 2.4); bx.translate(0, p.y - hgt / 2, 0);
            bx.rotateY(path.yaw((p.x0 + p.x1) / 2)); bx.translate(V.x, 0, V.z);
            glassSteps.push(bx);
            const top = new THREE.BoxGeometry(w, 0.08, 2.4); top.translate(0, p.y - 0.04, 0);
            top.rotateY(path.yaw((p.x0 + p.x1) / 2)); top.translate(V.x, 0, V.z);
            accent.addGeo(top);
            break;
          }
          const disc = new THREE.CylinderGeometry(r, r * 0.92, 0.32, 20); disc.translate(V.x, p.y - 0.16, V.z);
          bubbles.push(disc);
          const ring = new THREE.TorusGeometry(r * 0.98, 0.06, 6, 28); ring.rotateX(Math.PI / 2); ring.translate(V.x, p.y - 0.02, V.z);
          accent.addGeo(ring);
          break;
        }
        case 'mover': {
          const g = new THREE.Group();
          const gm = new BoxBatch();
          gm.add(p.x0, p.x1, -1.0, 0, zc - 0.6, zc + 0.6);
          const gondola = gm.build(new THREE.MeshLambertMaterial({ color: 0xe8e4da }), g)!;
          const rail = new BoxBatch();
          rail.add(p.x0, p.x1, 0, 0.08, zc + 0.55, zc + 0.65);
          rail.add(p.x0, p.x0 + 0.06, -1, 0, zc + 0.55, zc + 0.65); rail.add(p.x1 - 0.06, p.x1, -1, 0, zc + 0.55, zc + 0.65);
          rail.add(p.x0, p.x1, -1.0, -0.85, zc + 0.6, zc + 0.66);
          rail.build(new THREE.MeshLambertMaterial({ color: 0x3a6ea5 }), g);
          const lineGeo = new THREE.BufferGeometry();
          lineGeo.setAttribute('position', new THREE.Float32BufferAttribute([p.x0 + 0.3, 0, zc, p.x0 + 0.3, 30, zc, p.x1 - 0.3, 0, zc, p.x1 - 0.3, 30, zc], 3));
          g.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x222222 })));
          this.group.add(g);
          this.movers.push({ mesh: g, p });
          void gondola;
          break;
        }
      }
    }
    // ---- ルートガイド（実データの屋根は見分けにくいので、走る線を屋根の上に描く） ----
    if (real) {
      const pos: number[] = [], col: number[] = [];
      const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3();
      const quad = (x0: number, x1: number, y: number, z0: number, z1: number, c: number[]) => {
        path.pos(x0, y, z0, A); path.pos(x1, y, z0, B); path.pos(x1, y, z1, C); path.pos(x0, y, z1, D);
        pos.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z, A.x, A.y, A.z, C.x, C.y, C.z, D.x, D.y, D.z);
        for (let i = 0; i < 6; i++) col.push(...c);
      };
      const GOLD = [1.0, 0.83, 0.3], EDGE = [1.0, 0.45, 0.22];
      for (const p of stage.platforms) {
        if (p.type === 'bubble' || p.x1 - p.x0 < 0.4) continue;
        const y = p.y + 0.06;
        // 走る線（少し太めの帯を 2m ごとに曲げて敷く）
        for (let x = p.x0 + 0.15; x < p.x1 - 0.15; x += 2) {
          const xe = Math.min(p.x1 - 0.15, x + 2), z = railZ(stage.rail, (x + xe) / 2);
          quad(x, xe, y, z - 0.32, z + 0.32, GOLD);
        }
        // 端（踏み切り位置）を太い横線で
        const ze = railZ(stage.rail, p.x1);
        quad(p.x1 - 0.45, p.x1 - 0.05, y + 0.01, ze - 1.0, ze + 1.0, EDGE);
        const zs = railZ(stage.rail, p.x0);
        quad(p.x0 + 0.05, p.x0 + 0.3, y + 0.01, zs - 0.7, zs + 0.7, GOLD);
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
        const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 3; mesh.frustumCulled = false;
        this.group.add(mesh); this.disposables.push(m, g);
      }
    }
    const mMetal = new THREE.MeshLambertMaterial({ color: 0x4a4f57 });
    const mConcrete = new THREE.MeshLambertMaterial({ color: 0xd9d4ca });
    const mGlass = new THREE.MeshLambertMaterial({ color: 0x9ccbe0, transparent: true, opacity: 0.5, depthWrite: false });
    const mVent = new THREE.MeshLambertMaterial({ color: 0xe6e6e0 });
    const mAccent = new THREE.MeshLambertMaterial({ color: 0x5aa0c8 });
    metal.build(mMetal, this.group); concrete.build(mConcrete, this.group); glass.build(mGlass, this.group); vents.build(mVent, this.group); accent.build(mAccent, this.group);
    if (bubbles.length) {
      const mBub = new THREE.MeshLambertMaterial({ color: 0x9fe8ff, emissive: 0x4fb8e0, emissiveIntensity: 0.45, transparent: true, opacity: 0.62, depthWrite: false });
      const bm = new THREE.Mesh(mergeGeometries(bubbles), mBub); bm.renderOrder = 2; this.group.add(bm);
      this.disposables.push(mBub);
    }
    if (glassSteps.length) {
      const mG = new THREE.MeshLambertMaterial({ color: 0xbfefff, emissive: 0x3a9ac0, emissiveIntensity: 0.35, transparent: true, opacity: 0.38, depthWrite: false });
      const gm = new THREE.Mesh(mergeGeometries(glassSteps), mG); gm.renderOrder = 2; this.group.add(gm);
      this.disposables.push(mG);
    }
    this.adMat = new THREE.MeshLambertMaterial({ map: A.adAtlas, emissiveMap: A.adAtlas, emissive: 0xffffff, emissiveIntensity: 0.12 + P.night * 0.85 });
    if (ads.length) this.group.add(new THREE.Mesh(mergeGeometries(ads), this.adMat));
    this.disposables.push(mMetal, mConcrete, mGlass, mVent, mAccent, this.adMat);

    // ---- 店の看板（飾り）----
    const shopGeos: THREE.BufferGeometry[] = [];
    for (const s of stage.signs) {
      const g = atlasPlane(s.w, s.h, 8, 2, s.tex);
      g.translate(s.x, s.y, s.z);
      shopGeos.push(g);
    }
    // 背景の建物にも看板
    for (const b of bg) if (b.z1 > -60 && b.kind === 0 && b.h > 9 && R() < 0.35) {
      const w = 1.2, h = Math.min(6, b.h - 4);
      const g = atlasPlane(w, h, 8, 2, Math.floor(R() * 16)); g.translate(rr(b.x0 + 1, b.x1 - 1), rr(3, b.h - h - 1) + h / 2, b.z1 + 0.3);
      shopGeos.push(g);
    }
    this.shopMat = new THREE.MeshLambertMaterial({ map: A.shopAtlas, emissiveMap: A.shopAtlas, emissive: 0xffffff, emissiveIntensity: 0.1 + P.night * 0.9, side: THREE.DoubleSide });
    if (shopGeos.length) this.group.add(new THREE.Mesh(mergeGeometries(shopGeos), this.shopMat));
    this.disposables.push(this.shopMat);

    if (real) { this.buildRealScene(scene, L); this.buildRailing(); }
    // ---- 地面と道路 ----
    if (!real) {
    const groundMat = new THREE.MeshLambertMaterial({ map: A.ground, color: 0xb0aca4 });
    A.ground.repeat.set(200, 80);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1200), groundMat);
    ground.rotation.x = -Math.PI / 2; ground.position.set(L / 2, 0, -560);
    this.group.add(ground);
    const roadTex = A.road.clone(); roadTex.needsUpdate = true; roadTex.repeat.set((L + 600) / 12, 1);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(L + 600, 9), new THREE.MeshLambertMaterial({ map: roadTex }));
    road.rotation.x = -Math.PI / 2; road.position.set(L / 2, 0.03, -7.5);
    this.group.add(road);
    this.disposables.push(groundMat, roadTex);

    // ---- 高架・架線柱・駅 ----
    const viaduct = new BoxBatch(), poles = new BoxBatch(), plat = new BoxBatch(), yellow = new BoxBatch(), canopy = new BoxBatch();
    const stations = [{ c: 0, from: -110, to: 70 }, { c: L, from: L - 70, to: L + 110 }];
    const inStation = (x: number) => stations.some(s => x > s.from && x < s.to);
    // 高架は複々線：自分の電車の線路（z≈0）の窓側に、となりの線路が 2 本（窓の下を流れていく）
    const DECK = 10.0, EDGE = -11.2; // 目線（12.5m）から 2.5m 下＝実際の車窓の高さ関係
    viaduct.add(-300, L + 300, 9.2, DECK, EDGE, 0);
    // 外側の低い壁（窓の下で線路が見えるよう低め）と排水溝
    viaduct.add(-300, L + 300, DECK, DECK + 0.9, EDGE, EDGE + 0.22);
    // 高架の橋脚
    for (let x = -300; x < L + 300; x += 15) { viaduct.add(x - 0.7, x + 0.7, 0, 9.2, -3.6, -1.4); viaduct.add(x - 0.7, x + 0.7, 0, 9.2, -10.2, -8.0); }
    // 線路（バラスト・枕木・レール）
    const ballast = new BoxBatch(), sleepers = new BoxBatch(), rails = new BoxBatch();
    const tracks = [-4.3, -8.3];
    for (const tz of tracks) {
      const near = tz > -6; // 内側の線路は駅ではホームがあるので敷かない
      const segs: [number, number][] = [];
      let a = -300;
      for (let x = -300; x <= L + 300; x += 2) {
        const blocked = near && inStation(x);
        if (blocked && a < x) { if (x - a > 1) segs.push([a, x]); a = Infinity; }
        else if (!blocked && a === Infinity) a = x;
      }
      if (a < L + 300) segs.push([a, L + 300]);
      for (const [x0, x1] of segs) {
        ballast.add(x0, x1, DECK, DECK + 0.16, tz - 1.45, tz + 1.45);
        for (let x = x0 + 0.3; x < x1; x += 0.62) sleepers.add(x, x + 0.22, DECK + 0.16, DECK + 0.3, tz - 1.0, tz + 1.0);
        for (const g of [-0.534, 0.534]) { rails.add(x0, x1, DECK + 0.3, DECK + 0.46, tz + g - 0.035, tz + g + 0.035); }
      }
    }
    const mBallast = new THREE.MeshLambertMaterial({ color: 0x77726a });
    const mSleeper = new THREE.MeshLambertMaterial({ color: 0x9c968c });
    const mRail = new THREE.MeshLambertMaterial({ color: 0xb9bcc0, emissive: 0x30343a });
    ballast.build(mBallast, this.group); sleepers.build(mSleeper, this.group); rails.build(mRail, this.group);
    this.disposables.push(mBallast, mSleeper, mRail);
    for (let x = -300; x < L + 300; x += 50) {
      poles.add(x - 0.18, x + 0.18, DECK, 17.8, -10.9, -10.55);
      poles.add(x - 0.1, x + 0.1, 16.9, 17.15, -10.9, 0.8);
      poles.add(x - 0.08, x + 0.08, 15.6, 15.75, -10.8, 0.8);
    }
    for (const s of stations) {
      plat.add(s.from, s.to, DECK, 11.15, -6.6, -1.75);
      yellow.add(s.from, s.to, 11.15, 11.17, -2.35, -2.05);
      canopy.add(s.from + 10, s.to - 10, 15.1, 15.45, -7.0, -1.3);
      for (let x = s.from + 20; x < s.to - 10; x += 12) poles.add(x - 0.14, x + 0.14, 11.15, 15.1, -4.4, -4.12);
      // ベンチ・自販機（架空）
      for (let x = s.from + 20; x < s.to - 20; x += 36) { plat.add(x, x + 2.2, 11.15, 11.6, -6.1, -5.6); }
    }
    const mVia = new THREE.MeshLambertMaterial({ color: 0xbdb8ae });
    const mPole = new THREE.MeshLambertMaterial({ color: 0x6d737c });
    const mPlat = new THREE.MeshLambertMaterial({ color: 0xcfcac0 });
    const mYellow = new THREE.MeshBasicMaterial({ color: 0xf2c230 });
    const mCanopy = new THREE.MeshLambertMaterial({ color: 0xe4e1da });
    viaduct.build(mVia, this.group); poles.build(mPole, this.group); plat.build(mPlat, this.group); yellow.build(mYellow, this.group); canopy.build(mCanopy, this.group);
    this.disposables.push(mVia, mPole, mPlat, mYellow, mCanopy);
    // 架線
    const wire: number[] = [];
    for (const [y, zz] of [[16.4, -0.4], [17.6, -1.2], [16.4, -4.3], [17.6, -4.5], [16.4, -8.3], [17.6, -8.5]]) wire.push(-300, y, zz, L + 300, y, zz);
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    this.group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x23262b })));
    // 駅名標
    const st0 = stationById(stage.from), st1 = stationById(stage.to);
    for (const [s, st] of [[stations[0], st0], [stations[1], st1]] as const) {
      const t = TX.makeStationSignTexture(st.ja, st.en, st.kana, neighbor(st.id, -1).ja, neighbor(st.id, 1).ja);
      const m = new THREE.MeshLambertMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.25 + P.night * 0.6 });
      this.disposables.push(t, m);
      for (let x = s.from + 24; x < s.to - 20; x += 40) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), m);
        sign.position.set(x, 13.9, -6.2);
        this.group.add(sign);
      }
    }

    }

    // ---- 収集アイテム ----
    const tickets = stage.items.filter(i => i.type === 'ticket');
    const tGeo = new THREE.BoxGeometry(0.62, 0.4, 0.04);
    const tMat = new THREE.MeshLambertMaterial({ map: A.ticket, emissive: 0xffc94d, emissiveIntensity: 0.35 });
    this.tickets = new THREE.InstancedMesh(tGeo, tMat, Math.max(1, tickets.length));
    this.tickets.count = tickets.length;
    this.ticketData = tickets.map(t => ({ x: t.x, y: t.y, z: railZ(stage.rail, t.x), taken: false, scale: 1 }));
    this.group.add(this.tickets);
    this.disposables.push(tGeo, tMat);
    const sMat = new THREE.MeshLambertMaterial({ map: A.stamp, emissive: 0xff8060, emissiveIntensity: 0.3 });
    const sEdge = new THREE.MeshLambertMaterial({ color: 0xd9381e });
    const glowMat = new THREE.SpriteMaterial({ map: A.glow, color: 0xffd34d, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    for (const it of stage.items.filter(i => i.type === 'stamp')) {
      const g = new THREE.Group();
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 24), [sEdge, sMat, sMat]);
      coin.rotation.x = Math.PI / 2;
      g.add(coin);
      const glow = new THREE.Sprite(glowMat); glow.scale.setScalar(2.4); g.add(glow);
      const zc = railZ(stage.rail, it.x);
      path.pos(it.x, it.y, zc, g.position); g.rotation.y = path.yaw(it.x);
      this.group.add(g);
      this.stamps.push({ mesh: g, x: it.x, y: it.y, z: zc, taken: false, scale: 1 });
    }
    this.disposables.push(sMat, sEdge, glowMat);

    // ---- 出口マーカー（隠れる区間）----
    const arrowMat = new THREE.MeshBasicMaterial({ map: A.arrow, transparent: true, depthWrite: false });
    for (const mk of stage.markers) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), arrowMat);
      m.position.set(mk.x, mk.y, railZ(stage.rail, mk.x) + 1.2);
      m.renderOrder = 3;
      this.group.add(m); this.markers.push(m);
    }
    this.disposables.push(arrowMat);
    void quality;
  }

  /** 実データ（PLATEAU）の建物メッシュを描画する */
  private buildRealScene(scene: SceneData | undefined, L: number) {
    // 地面（夢洲の造成地）と海
    const gm = new THREE.MeshLambertMaterial({ color: 0x8f8a80 });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(L + 1600, 1600), gm);
    g.rotation.x = -Math.PI / 2; if (this.path.curved) g.position.set(0, -0.05, 0); else g.position.set(L / 2, -0.05, -500);
    const sm = new THREE.MeshLambertMaterial({ color: 0x3f7fa8 });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), sm);
    sea.rotation.x = -Math.PI / 2; if (this.path.curved) sea.position.set(0, -1.5, 0); else sea.position.set(L / 2, -1.5, -500);
    this.group.add(g, sea);
    this.disposables.push(gm, sm);
    if (!scene) return;
    const dec = (b64: string) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
    const loader = new THREE.TextureLoader();
    const texs = (scene.texUrls ?? []).map(url => {
      const t = loader.load(url);
      t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      this.disposables.push(t);
      return t;
    });
    for (const g of scene.groups) {
      const u8 = dec(g.pos);
      const i16 = new Int16Array(u8.buffer, 0, u8.length >> 1);
      const pos = new Float32Array(i16.length);
      for (let i = 0; i < pos.length; i++) pos[i] = i16[i] * scene.scale;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      let mat: THREE.Material;
      if (g.page >= 0 && g.uv) {
        const ub = dec(g.uv);
        const u16 = new Uint16Array(ub.buffer, 0, ub.length >> 1);
        geo.setAttribute('uv', new THREE.BufferAttribute(u16, 2, true));
        mat = new THREE.MeshLambertMaterial({ map: texs[g.page] ?? null, side: THREE.DoubleSide });
      } else if (g.page === -2) {
        // リングの木部（テクスチャなし）：板張りの木目を、リングの円周方向に沿って貼る
        const rl = this.stage.railing;
        const cx = rl?.cx ?? 0, cz = rl?.cz ?? 0;
        const uv = new Float32Array(pos.length / 3 * 2);
        const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
        for (let t = 0; t < pos.length / 9; t++) {
          const o = t * 9;
          e1.set(pos[o + 3] - pos[o], pos[o + 4] - pos[o + 1], pos[o + 5] - pos[o + 2]);
          e2.set(pos[o + 6] - pos[o], pos[o + 7] - pos[o + 1], pos[o + 8] - pos[o + 2]);
          n.crossVectors(e1, e2).normalize();
          const up = Math.abs(n.y) > 0.6;
          const mx = (pos[o] + pos[o + 3] + pos[o + 6]) / 3 - cx, mz = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3 - cz;
          const thm = Math.atan2(mz, mx);
          for (let v = 0; v < 3; v++) {
            const x = pos[o + v * 3] - cx, y = pos[o + v * 3 + 1], z = pos[o + v * 3 + 2] - cz;
            let th = Math.atan2(z, x); if (th - thm > Math.PI) th -= 2 * Math.PI; if (th - thm < -Math.PI) th += 2 * Math.PI;
            const r = Math.hypot(x, z);
            // 板 1 枚 = 幅 0.15m、テクスチャ 1 枚 = 長さ 4m × 板 8 枚
            uv[(t * 3 + v) * 2] = th * r / 4;
            uv[(t * 3 + v) * 2 + 1] = (up ? r : y) / 1.2;
          }
        }
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        const wood = TX.makeWoodDeckTexture(); this.disposables.push(wood);
        mat = new THREE.MeshLambertMaterial({ map: wood, color: 0xe8d2b0, side: THREE.DoubleSide });
      } else {
        const tc = dec(g.triColor ?? '');
        const c = new Float32Array(pos.length);
        for (let t = 0; t < tc.length / 3; t++) for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) c[t * 9 + v * 3 + k] = tc[t * 3 + k] / 255;
        geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
        mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      }
      geo.computeVertexNormals(); // 非インデックスなので面法線（フラット）
      this.group.add(new THREE.Mesh(geo, mat));
      this.disposables.push(mat);
    }
  }

  /** リング内縁の手すり（柱 1.5m おき・笠木・中段の横桟） */
  private buildRailing() {
    const rl = this.stage.railing; if (!rl) return;
    const posts = new BoxBatch(), rails: THREE.BufferGeometry[] = [];
    const H = (th: number) => { const n = rl.heights.length; let k = ((th / (2 * Math.PI)) * n) % n; if (k < 0) k += n; const k0 = Math.floor(k), f = k - k0; return rl.heights[k0] * (1 - f) + rl.heights[(k0 + 1) % n] * f; };
    const circ = 2 * Math.PI * rl.r, N = Math.round(circ / 1.5);
    const tmp = new THREE.Object3D();
    for (let i = 0; i < N; i++) {
      const th = i / N * 2 * Math.PI, h = H(th);
      const g = new THREE.BoxGeometry(0.07, 1.1, 0.07);
      g.translate(0, h + 0.55, 0);
      g.translate(rl.cx + rl.r * Math.cos(th), 0, rl.cz + rl.r * Math.sin(th));
      posts.addGeo(g);
    }
    for (const [dy, thick] of [[1.1, 0.07], [0.55, 0.035]] as const) {
      const pts: number[] = [];
      const M = Math.round(circ / 1.0);
      for (let i = 0; i <= M; i++) { const th = i / M * 2 * Math.PI; pts.push(rl.cx + rl.r * Math.cos(th), H(th) + dy, rl.cz + rl.r * Math.sin(th)); }
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: pts.length / 3 }, (_, k) => new THREE.Vector3(pts[k * 3], pts[k * 3 + 1], pts[k * 3 + 2])), true);
      rails.push(new THREE.TubeGeometry(curve, M, thick, 5, true));
    }
    void tmp;
    const mPost = new THREE.MeshLambertMaterial({ color: 0x8a6440 });
    posts.build(mPost, this.group);
    const mRail = new THREE.MeshLambertMaterial({ color: 0xa57a4e });
    for (const r of rails) this.group.add(new THREE.Mesh(r, mRail));
    this.disposables.push(mPost, mRail);
  }

  resetItems() {
    for (const t of this.ticketData) { t.taken = false; t.scale = 1; }
    for (const s of this.stamps) { s.taken = false; s.scale = 1; s.mesh.visible = true; }
  }

  /** プレイヤー位置との当たり判定。取得したアイテム種別の配列を返す */
  collect(x: number, y: number, out: { type: 'ticket' | 'stamp'; x: number; y: number; z: number }[]) {
    out.length = 0;
    for (const t of this.ticketData) {
      if (t.taken || Math.abs(t.x - x) > 0.8) continue;
      if (Math.abs(t.y - (y + 0.85)) < 1.15) { t.taken = true; const w = this.path.pos(t.x, t.y, t.z); out.push({ type: 'ticket', x: w.x, y: t.y, z: w.z }); }
    }
    for (const s of this.stamps) {
      if (s.taken || Math.abs(s.x - x) > 1.0) continue;
      if (Math.abs(s.y - (y + 0.85)) < 1.4) { s.taken = true; const w = this.path.pos(s.x, s.y, s.z); out.push({ type: 'stamp', x: w.x, y: s.y, z: w.z }); }
    }
    return out;
  }

  update(dt: number, t: number, cam: THREE.Camera, focus: THREE.Vector3, hiddenNow: boolean) {
    this.uniforms.uTime.value = t;
    this.skyMat.uniforms.time.value = t;
    this.sky.position.copy(cam.position);
    // チケットの回転
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    const camX = this.path.curved ? this.viewX : cam.position.x;
    this.ticketData.forEach((d, i) => {
      if (d.taken) d.scale = Math.max(0, d.scale - dt * 8);
      const vis = Math.abs(d.x - camX) < 60;
      const s = vis ? d.scale : 0;
      e.set(0, t * 3 + d.x * 0.3, 0); q.setFromEuler(e);
      this.path.pos(d.x, d.y + Math.sin(t * 3 + d.x) * 0.08 + (1 - d.scale) * 0.8, d.z, pos);
      m4.compose(pos, q, sc.set(s * (1 + (1 - d.scale)), s * (1 + (1 - d.scale)), s));
      this.tickets.setMatrixAt(i, m4);
    });
    this.tickets.instanceMatrix.needsUpdate = true;
    for (const s of this.stamps) {
      if (s.taken) { s.scale = Math.max(0, s.scale - dt * 4); s.mesh.position.y = s.y + (1 - s.scale) * 2; }
      s.mesh.visible = s.scale > 0.01;
      s.mesh.scale.setScalar(s.scale * (1 + Math.sin(t * 4) * 0.06) + (s.taken ? (1 - s.scale) * 0.8 : 0));
      s.mesh.children[0].rotation.z = Math.sin(t * 2) * 0.5;
    }
    for (const mv of this.movers) mv.mesh.position.y = CourseIndex.top(mv.p, t);
    for (const m of this.markers) { m.position.y += Math.sin(t * 5) * 0.004; m.scale.setScalar(1 + Math.sin(t * 6) * 0.08); }

    // 遮蔽物の透過（カメラとキャラの間に入った建物）
    const cx = cam.position.x, cz = cam.position.z, cy = cam.position.y;
    const px = focus.x, pz = focus.z, py = focus.y;
    let dirty = false;
    this.courseBuildings.forEach((b, i) => {
      let target = 1;
      if (b.occlude === "fade") {
        if (b.z1 < pz - 0.2) { /* 後ろ */ } else {
          const t0 = Math.max(0, (b.z1 - cz) / (pz - cz)), t1 = Math.min(1, (b.z0 - cz) / (pz - cz));
          if (t0 < 1 && t1 > 0) {
            const xa = cx + (px - cx) * t0, xb = cx + (px - cx) * t1;
            const lo = Math.min(xa, xb) - 0.6, hi = Math.max(xa, xb) + 0.6;
            if (hi > b.x0 && lo < b.x1) {
              const ya = cy + (py + 0.3 - cy) * t0, yb = cy + (py + 0.3 - cy) * t1;
              if (b.h > Math.min(ya, yb) + 0.1) target = 0.22;
            }
          }
        }
      }
      const f = this.fades[i] + (target - this.fades[i]) * Math.min(1, dt * 10);
      if (Math.abs(f - this.fades[i]) > 0.001) { this.fades[i] = f; this.courseParams.setZ(i, f); dirty = true; }
    });
    if (dirty) this.courseParams.needsUpdate = true;
  }

  dispose() {
    this.group.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
  }
}
