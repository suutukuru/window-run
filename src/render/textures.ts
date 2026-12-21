// キャンバスで生成するテクスチャ（看板・広告・切符など）。すべて架空のデザイン。
import * as THREE from 'three';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}
function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
const JP = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",sans-serif';
const JPM = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif';

// 縦型の店舗看板（架空の店名）
const SHOP_SIGNS: [string, string, string][] = [
  ['喫茶 ひだまり', '#7a2e1d', '#fff3d6'], ['たこ焼 ふくろう', '#e8452c', '#fff'], ['やまびこ薬局', '#1d6fb8', '#fff'],
  ['酒場 ひょうたん', '#2a2a2a', '#ffd34d'], ['麺処 夜鳴', '#b8211f', '#fff'], ['歯科 みなと', '#ffffff', '#1d7fa8'],
  ['珈琲 しおさい', '#183a4a', '#f2e2c4'], ['質 まるた', '#0f5132', '#fff'], ['お好み焼 鉄板屋', '#f2a516', '#3a1a00'],
  ['ホテル 浪花館', '#4b1d5e', '#ffd6f2'], ['串かつ 二度漬', '#151515', '#ff6a3d'], ['文具 つばめ堂', '#f5f0e6', '#c0392b'],
  ['ゲーム ピコ', '#ff2f92', '#fff'], ['整骨院 ほぐし', '#2f8f5b', '#fff'], ['ビル 第三栄光', '#d9d9d9', '#333'], ['カラオケ 星屑', '#2340c8', '#ffe94d'],
];
export function makeShopSignAtlas() {
  const cw = 128, ch = 512;
  const [c, g] = canvas(cw * 8, ch * 2);
  SHOP_SIGNS.forEach(([name, bg, fg], i) => {
    const x = (i % 8) * cw, y = Math.floor(i / 8) * ch;
    g.fillStyle = bg; g.fillRect(x, y, cw, ch);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(x + 8, y + 8, cw - 16, ch - 16);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const chars = [...name.replace(' ', '')];
    const fs = Math.min(84, (ch - 60) / chars.length);
    g.font = `bold ${fs}px ${i % 3 === 0 ? JPM : JP}`;
    chars.forEach((chh, k) => g.fillText(chh, x + cw / 2, y + 34 + fs * (k + 0.5)));
  });
  return tex(c);
}

// 横長の広告看板（架空の商品・企業）
const ADS: { t: string; s: string; bg: string; fg: string; ac: string }[] = [
  { t: '車窓ラン', s: 'WINDOW RUN', bg: '#0e1a2b', fg: '#fff4e0', ac: '#ff6a3d' },
  { t: 'ソラマメ牛乳', s: 'まいにち、ひと口。', bg: '#e9f6ff', fg: '#1b4f8a', ac: '#7cc242' },
  { t: 'とびうおカメラ', s: '駅前 3F', bg: '#ffde2e', fg: '#111', ac: '#e8452c' },
  { t: 'ナミハヤ不動産', s: '0120-00-0000', bg: '#1f7a4d', fg: '#fff', ac: '#ffd34d' },
  { t: 'からっと唐揚', s: '揚げたて 1個80円', bg: '#ff7a1a', fg: '#fff', ac: '#5a2600' },
  { t: 'ゆめ湯', s: 'スーパー銭湯 24h', bg: '#2a3f9e', fg: '#fff', ac: '#8fd3ff' },
  { t: 'ハコビ便', s: 'どこでも、届ける。', bg: '#fff4e0', fg: '#d9381e', ac: '#1f3b5c' },
  { t: 'みかん炭酸', s: 'シュワッと大阪', bg: '#ff9f1c', fg: '#fff', ac: '#2e7d32' },
  { t: '英会話ペラペラ', s: '無料体験レッスン', bg: '#ffffff', fg: '#c2185b', ac: '#333' },
  { t: 'ねむりや寝具', s: '枕、えらべます。', bg: '#3c2a5a', fg: '#ffe7a8', ac: '#b39ddb' },
  { t: 'ぴかぴか歯科', s: '駅徒歩1分', bg: '#e0f7fa', fg: '#00838f', ac: '#26c6da' },
  { t: '大衆割烹 しん', s: '昼定食 750円', bg: '#2b1b12', fg: '#f6e3c5', ac: '#c0392b' },
  { t: 'ドーナツ丸', s: 'できたて', bg: '#ffd1dc', fg: '#8e244d', ac: '#ff8fab' },
  { t: '速達自転車', s: 'CYCLE COURIER', bg: '#111', fg: '#9cff57', ac: '#9cff57' },
  { t: 'くじら書店', s: '本と、ひと休み。', bg: '#cfe8ff', fg: '#0b3d6b', ac: '#0b3d6b' },
  { t: 'オクトパス塾', s: '合格まで伴走', bg: '#ff4d4d', fg: '#fff', ac: '#fff' },
];
export function makeAdAtlas() {
  const cw = 512, ch = 256;
  const [c, g] = canvas(cw * 4, ch * 4);
  ADS.forEach((a, i) => {
    const x = (i % 4) * cw, y = Math.floor(i / 4) * ch;
    g.fillStyle = a.bg; g.fillRect(x, y, cw, ch);
    g.fillStyle = a.ac; g.fillRect(x, y + ch - 34, cw, 34);
    g.beginPath(); g.arc(x + cw - 70, y + 80, 48, 0, Math.PI * 2); g.fill();
    g.fillStyle = a.fg; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = `900 ${a.t.length > 6 ? 64 : 80}px ${JP}`; g.fillText(a.t, x + 28, y + 100, cw - 140);
    g.font = `bold 34px ${JP}`; g.fillText(a.s, x + 30, y + 175, cw - 60);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 8; g.strokeRect(x + 4, y + 4, cw - 8, ch - 8);
  });
  return tex(c);
}

export function makeTicketTexture() {
  const [c, g] = canvas(256, 160);
  const grad = g.createLinearGradient(0, 0, 256, 160);
  grad.addColorStop(0, '#ffe9a8'); grad.addColorStop(1, '#ffc94d');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 160);
  g.strokeStyle = '#b5651d'; g.lineWidth = 6; g.setLineDash([10, 6]); g.strokeRect(10, 10, 236, 140);
  g.setLineDash([]); g.fillStyle = '#7a3a00'; g.font = `900 46px ${JP}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('乗車券', 128, 66); g.font = `bold 22px ${JP}`; g.fillText('WINDOW RUN', 128, 112);
  return tex(c);
}

export function makeStampTexture() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#fff4e0'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#d9381e'; g.lineWidth = 12; g.beginPath(); g.arc(128, 128, 108, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 4; g.beginPath(); g.arc(128, 128, 90, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#d9381e'; g.font = `900 64px ${JPM}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('駅', 128, 112); g.font = `bold 26px ${JP}`; g.fillText('STAMP', 128, 170);
  return tex(c);
}

export function makeShadowTexture() {
  const [c, g] = canvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)'); grad.addColorStop(0.6, 'rgba(0,0,0,0.45)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,244,224,0.85)'; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.stroke();
  return tex(c, false);
}

export function makeGlowTexture() {
  const [c, g] = canvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.6)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return tex(c, false);
}

export function makeArrowTexture() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#ffd34d'; g.strokeStyle = '#3a1a00'; g.lineWidth = 14; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(40, 96); g.lineTo(140, 96); g.lineTo(140, 40); g.lineTo(226, 128); g.lineTo(140, 216); g.lineTo(140, 160); g.lineTo(40, 160); g.closePath();
  g.stroke(); g.fill();
  return tex(c);
}

// からくさ模様のふろしき
export function makeFuroshikiTexture() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#2f9e57'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#eaf7e8'; g.lineWidth = 7; g.lineCap = 'round';
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    const cx = i * 64 + (j % 2) * 32, cy = j * 64;
    g.beginPath();
    for (let t = 0; t < Math.PI * 3; t += 0.15) { const r = 4 + t * 6; const x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r; t === 0 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

export function makeGroundTexture() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#6b6a68'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) { const v = 90 + Math.random() * 40; g.fillStyle = `rgba(${v},${v},${v},0.25)`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
  const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

export function makeRoadTexture() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#4a4b4e'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#9a9890'; g.fillRect(0, 0, 256, 30); g.fillRect(0, 226, 256, 30);
  g.fillStyle = '#f3f0e6'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 124, 34, 6);
  g.fillStyle = '#e6c34a'; g.fillRect(0, 36, 256, 3);
  const t = tex(c); t.wrapS = THREE.RepeatWrapping; return t;
}

export function makeStationSignTexture(ja: string, en: string, kana: string, prevJa: string, nextJa: string) {
  const [c, g] = canvas(1024, 256);
  g.fillStyle = '#fbfbf7'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#1f3b5c'; g.fillRect(0, 186, 1024, 70);
  g.fillStyle = '#ff6a3d'; g.fillRect(0, 178, 1024, 8);
  g.fillStyle = '#1b1b1b'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 104px ${JP}`; g.fillText(ja, 512, 82);
  g.font = `bold 30px ${JP}`; g.fillText(kana + '　' + en, 512, 150);
  g.fillStyle = '#fff'; g.font = `bold 34px ${JP}`;
  g.textAlign = 'left'; g.fillText('◀ ' + prevJa, 24, 222);
  g.textAlign = 'right'; g.fillText(nextJa + ' ▶', 1000, 222);
  return tex(c);
}

export function makeToonGradient() {
  const data = new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
}

// 木のデッキ（板張り）。u = 進行方向（板の長さ方向）、v = 板の幅方向
export function makeWoodDeckTexture() {
  const [c, g] = canvas(512, 512);
  const W = 512, boards = 8, bw = W / boards;
  for (let b = 0; b < boards; b++) {
    const base = 150 + Math.random() * 30;
    g.fillStyle = `rgb(${base + 40},${base + 8},${base - 40})`; g.fillRect(0, b * bw, W, bw);
    // 木目
    for (let k = 0; k < 18; k++) {
      g.strokeStyle = `rgba(90,55,25,${0.08 + Math.random() * 0.12})`; g.lineWidth = 1 + Math.random() * 1.5;
      const y = b * bw + Math.random() * bw; g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= W; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + k) * 2);
      g.stroke();
    }
    // 板の継ぎ目（縦）と隙間（横）
    g.fillStyle = 'rgba(40,24,10,0.55)'; g.fillRect(0, b * bw, W, 2);
    const off = Math.random() * W; g.fillRect((off) % W, b * bw, 3, bw);
  }
  const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
