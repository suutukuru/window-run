// 画面遷移と1ステージ完走のスモークテスト（スクリーンショットを tests/shots に保存）
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const PORT = 4173;
const out = new URL('./shots/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise(r => setTimeout(r, 1500));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
let fail = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: false });
  if (process.env.JA) await ctx.addInitScript(() => { if (!localStorage.getItem('windowrun.save.v1')) localStorage.setItem('windowrun.save.v1', JSON.stringify({ settings: { lang: 'ja' } })); });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const speed = process.env.SPEED ?? '6';
  await page.goto(`http://localhost:${PORT}/?autoplay=1`);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: out + '01-title.png' });
  await page.mouse.click(400, 200);
  await page.waitForTimeout(900);
  await page.screenshot({ path: out + '02-main.png' });
  await page.getByText(/ステージ|Stages/).first().click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: out + '03-stages.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.getByText(/^設定$|^Settings$/).first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: out + '04-settings.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.getByText(/キャラクター|Characters/).first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out + '05-chars.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.getByText(/あそびかた|How to Play/).first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: out + '06-howto.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.getByText(/クレジット|Credits/).first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: out + '07-credits.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  // ステージ開始
  await page.locator('.ride-card .btn.primary').click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out + '08-countdown.png' });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: out + '09-run.png' });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out + '10-run.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.screenshot({ path: out + '11-pause.png' });
  await page.getByText(/つづける|Resume/).first().click();
  await page.evaluate((s) => { window.__game.timeScale = Number(s); }, speed);
  const shots = [0.25, 0.45, 0.6, 0.8];
  for (const [i, p] of shots.entries()) {
    await page.waitForFunction((p) => window.__game.progress >= p, p, { timeout: 120000 });
    await page.evaluate(() => { window.__game.timeScale = 1; });
    await page.waitForTimeout(300);
    await page.screenshot({ path: out + `12-run-${i}.png` });
    await page.evaluate((s) => { window.__game.timeScale = Number(s); }, speed);
  }
  await page.waitForSelector('.screen.result', { timeout: 120000 });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: out + '13-result.png' });
  const stats = await page.evaluate(() => ({ misses: window.__game.stats.misses, tickets: window.__game.stats.tickets, fps: window.__game.fps }));
  console.log('result', stats);
  // 縦向き
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const p2 = await ctx2.newPage();
  await p2.goto(`http://localhost:${PORT}/`);
  await p2.waitForTimeout(2500);
  await p2.screenshot({ path: out + '14-portrait.png' });
} catch (e) { console.error(e); fail = true; }
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
server.kill();
process.exit(fail || errors.length ? 1 : 0);
