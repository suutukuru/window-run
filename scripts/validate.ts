// 全ステージを自動操縦で走らせ、クリア可能かを検証する。
// 使い方: npx tsx scripts/validate.ts [--noglide]
import { readdirSync, readFileSync } from 'node:fs';
import feelJson from '../src/config/feel.json' with { type: 'json' };
import type { Feel, StageData } from '../src/core/types';
import { buildCourse, newPlayer, stepPlayer } from '../src/core/physics';
import { TrainState } from '../src/core/train';
import { Autopilot } from '../src/core/autopilot';

const feel = feelJson as unknown as Feel;
const glide = !process.argv.includes('--noglide');
const dir = new URL('../src/stages/', import.meta.url);
let fail = 0;
for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const st = JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as StageData;
  const course = buildCourse(st);
  const tr = new TrainState(st.train, st.length);
  const start = st.platforms[0];
  const p = newPlayer(0, start.y);
  const ap = new Autopilot(course, feel, glide);
  const dt = 1 / 120; let t = 0, jumps = 0, dbl = 0, glideT = 0;
  const t0 = Date.now();
  while (!tr.arrived && !p.dead && t < 600) {
    tr.step(dt);
    const inp = ap.next(p, tr, t);
    stepPlayer(p, inp, tr.s, t, dt, course, feel, glide);
    if (p.jumpEvent === 1) jumps++; if (p.jumpEvent === 2) dbl++; if (p.gliding) glideT += dt;
    t += dt;
  }
  const ok = tr.arrived && !p.dead;
  if (!ok) fail++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${st.id} t=${t.toFixed(1)}s x=${p.x.toFixed(1)} y=${p.y.toFixed(1)} dead=${p.dead} jumps=${jumps} dbl=${dbl} glide=${glideT.toFixed(1)}s (${Date.now() - t0}ms)`);
}
process.exit(fail ? 1 : 0);
