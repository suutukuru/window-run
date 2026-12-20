// パーティクル（着地の砂ぼこり・アイテム取得のきらめき・速度感の風）
import * as THREE from 'three';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; r: number; g: number; b: number; grav: number }

export class Effects {
  points: THREE.Points;
  private ps: P[] = [];
  private geo = new THREE.BufferGeometry();
  private pos: Float32Array; private col: Float32Array; private size: Float32Array;
  constructor(glow: THREE.Texture, private max = 600) {
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glow }, scale: { value: 600 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float scale;
        void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb, vC.a * t.a); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }
  setScale(h: number) { (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.9; }
  burst(x: number, y: number, z: number, n: number, color: number, speed: number, size: number, grav = -6, spread = 1) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n && this.ps.length < this.max; i++) {
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.3) * Math.PI * spread;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.ps.push({ x, y, z, vx: Math.cos(a) * Math.cos(e) * v, vy: Math.sin(e) * v + speed * 0.3, vz: Math.sin(a) * Math.cos(e) * v,
        life: 0, max: 0.35 + Math.random() * 0.45, size: size * (0.6 + Math.random() * 0.8), r: c.r, g: c.g, b: c.b, grav });
    }
  }
  dust(x: number, y: number, z: number, n = 10) {
    for (let i = 0; i < n && this.ps.length < this.max; i++) {
      this.ps.push({ x: x + (Math.random() - 0.5) * 0.5, y: y + 0.05, z: z + (Math.random() - 0.5) * 0.5, vx: -2 - Math.random() * 3, vy: Math.random() * 1.5, vz: (Math.random() - 0.5) * 2,
        life: 0, max: 0.4 + Math.random() * 0.3, size: 0.35 + Math.random() * 0.3, r: 0.85, g: 0.82, b: 0.76, grav: -1 });
    }
  }
  update(dt: number) {
    const ps = this.ps;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i]; p.life += dt;
      if (p.life >= p.max) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
      p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i], k = 1 - p.life / p.max;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.g; this.col[i * 4 + 2] = p.b; this.col[i * 4 + 3] = k;
      this.size[i] = p.size * (0.5 + k * 0.5);
    }
    this.geo.setDrawRange(0, ps.length);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.size as THREE.BufferAttribute).needsUpdate = true;
  }
  clear() { this.ps.length = 0; }
}
