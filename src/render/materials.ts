// 建物用の手続き的マテリアル（窓・1階の店舗帯・夜の窓明かり・ディザ透過）
import * as THREE from 'three';

export interface BuildingUniforms { uNight: { value: number }; uTime: { value: number } }

export function makeBuildingMaterial(shared: BuildingUniforms) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = shared.uNight;
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aParams;
flat varying vec4 vParams;
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec3 vLocal;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  vec4 wp4 = vec4(transformed, 1.0);
  mat3 nm = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    wp4 = instanceMatrix * wp4;
    nm = nm * mat3(instanceMatrix);
  #endif
  wp4 = modelMatrix * wp4;
  vWPos = wp4.xyz;
  vWNrm = normalize(nm * objectNormal);
  vParams = aParams;
  vLocal = position;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uNight;
uniform float uTime;
flat varying vec4 vParams;
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec3 vLocal;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float bayer4(vec2 p){
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y*4;
  float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  for (int k=0;k<16;k++){ if(k==i) return (m[k]+0.5)/16.0; }
  return 0.5;
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float fade = vParams.z;
  if (fade < 0.995) { if (bayer4(gl_FragCoord.xy) > fade) discard; }
  vec3 n = normalize(vWNrm);
  float seed = floor(vParams.x * 997.0 + 0.5) / 997.0;
  float style = floor(vParams.y + 0.5);
  float kind = floor(vParams.w + 0.5); // 0 normal, 1 station, 2 glass tower, 3 house
  if (n.y < 0.5) {
    vec2 uv = abs(n.x) > 0.5 ? vec2(vWPos.z, vWPos.y) : vec2(vWPos.x, vWPos.y);
    float fh = kind > 1.5 && kind < 2.5 ? 3.8 : 3.1;
    float fw = mix(1.8, 3.4, fract(style * 0.618 + 0.13));
    float baseY = 0.0;
    vec2 cell = vec2((uv.x + seed * 7.0) / fw, (uv.y - baseY) / fh);
    vec2 f = fract(cell); vec2 id = floor(cell);
    float wx = mix(0.14, 0.3, fract(style * 0.37));
    float wy0 = mix(0.22, 0.38, fract(style * 0.71));
    float win = step(wx, f.x) * step(f.x, 1.0 - wx) * step(wy0, f.y) * step(f.y, 0.86);
    if (kind > 1.5 && kind < 2.5) win = step(0.06, f.x) * step(f.y, 0.92) * step(0.08, f.y); // ガラス張り
    float shop = 1.0 - step(3.6, uv.y);
    float r = h21(id + seed * 13.1);
    vec3 glass = mix(vec3(0.16, 0.21, 0.28), vec3(0.42, 0.55, 0.68), 0.35 + 0.3 * r) * (1.0 - uNight * 0.75);
    if (kind > 0.5 && kind < 1.5) { win *= 0.0; }
    if (shop > 0.5 && kind < 0.5) {
      // 1階の店舗帯
      float sf = step(0.3, uv.y) * step(uv.y, 2.9);
      vec3 shopc = mix(vec3(0.35, 0.33, 0.30), vec3(0.85, 0.82, 0.70), r);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.75, shopc, sf * 0.8);
      totalEmissiveRadiance += vec3(1.0, 0.78, 0.45) * sf * uNight * 0.9 * step(0.3, r);
      win = 0.0;
    }
    // 窓枠のライン
    float ledge = smoothstep(0.0, 0.04, f.y) * (1.0 - smoothstep(0.96, 1.0, f.y));
    diffuseColor.rgb *= mix(0.86, 1.0, ledge);
    diffuseColor.rgb = mix(diffuseColor.rgb, glass, win);
    float lit = step(r, mix(0.08, 0.55, uNight)) * win;
    vec3 warm = mix(vec3(1.0, 0.82, 0.55), vec3(0.75, 0.9, 1.0), step(0.7, h21(id + 3.7)));
    totalEmissiveRadiance += warm * lit * (0.15 + uNight * 1.4);
  } else {
    // 屋上：パラペットの縁取り
    float edge = 1.0 - smoothstep(0.0, 0.35, min(min(abs(vLocal.x + 0.5), abs(vLocal.x - 0.5)), min(abs(vLocal.z + 0.5), abs(vLocal.z - 0.5))) * 6.0);
    diffuseColor.rgb = mix(diffuseColor.rgb * 0.82, diffuseColor.rgb * 1.08, edge);
  }
  // 地面付近を暗く（簡易AO）
  diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 9.0, vWPos.y));
}`);
  };
  mat.customProgramCacheKey = () => 'building-v1';
  return mat;
}

/** 輪郭線（反転ハル）用 */
export function makeOutlineMaterial(color: number, thickness: number) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
transformed += normalize(normal) * ${thickness.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => 'outline-' + thickness;
  return m;
}
