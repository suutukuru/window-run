import './ui/styles.css';
import { Game } from './game';
import { App } from './ui/app';

const canvas = document.getElementById('gl') as HTMLCanvasElement;
let game: Game;
try {
  game = new Game(canvas);
} catch (e) {
  document.getElementById('screens')!.innerHTML = '<div class="screen in center" style="background:#0e1a2b;padding:30px;text-align:center"><p>WebGL を初期化できませんでした。<br>ブラウザを更新するか、別のブラウザでお試しください。</p></div>';
  throw e;
}
const app = new App(game);
// 前回選んだキャラクター（VRM は読み込み後に差し替わる）
import { save } from './save';
import { AVATARS } from './render/avatars';
if (save.character !== 'hakobi') {
  if (AVATARS.some(a => a.id === save.character)) game.useAvatar(save.character).catch(e => console.warn('avatar', e));
  else save.character = 'hakobi';
}
(window as unknown as { __game: Game; __app: App }).__game = game;
(window as unknown as { __game: Game; __app: App }).__app = app;

let last = performance.now();
function loop(now: number) {
  const dt = (now - last) / 1000; last = now;
  game.frame(dt);
  app.tick(Math.min(0.1, dt));
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
