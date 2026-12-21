// 画面遷移とメニュー（タイトル・メイン・ステージ選択・HUD・ポーズ・リザルト・設定 ほか）
import { Game, RunStats } from '../game';
import { AVATARS } from '../render/avatars';
import { STAGES, EXTRA_STAGES, findStage, stageIndex, stageTotals } from '../data/stages';
import { LOOP_STATIONS, stationById } from '../data/stations';
import type { StageData } from '../core/types';
import { TrainState } from '../core/train';
import { audio } from '../audio/audio';
import { save, persist, record, resetSave } from '../save';
import { t, Key } from '../i18n';
import { h, svg, btn, icon, MenuNav } from './dom';
import { CharacterPreview } from './preview';

const VERSION = 'v0.1.0';
type ScreenName = 'splash' | 'title' | 'main' | 'stages' | 'chars' | 'records' | 'settings' | 'howto' | 'credits' | 'game' | 'pause' | 'result';

const stName = (id: string) => save.settings.lang === 'ja' ? stationById(id).ja : stationById(id).en;
const stSub = (id: string) => save.settings.lang === 'ja' ? stationById(id).en : stationById(id).ja;
function estTime(st: StageData) { const tr = new TrainState(st.train, st.length); let s = 0; while (!tr.arrived && s < 900) { tr.step(1 / 30); s += 1 / 30; } return s; }
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const stars = (d: number) => '★'.repeat(Math.max(1, Math.min(5, Math.round(d * 6)))) + '☆'.repeat(5 - Math.max(1, Math.min(5, Math.round(d * 6))));
const unlocked = (i: number) => i === 0 || !!save.stages[STAGES[i - 1].id]?.cleared;

export function computeRank(st: StageData, s: RunStats) {
  const tot = stageTotals(st);
  const r = tot.tickets ? s.tickets / tot.tickets : 1;
  const stamps = s.stamps.filter(Boolean).length;
  const score = r * 70 + stamps * 10;
  let rank = score >= 95 ? 'S' : score >= 75 ? 'A' : score >= 50 ? 'B' : 'C';
  if (rank === 'S' && s.usedCheckpoint) rank = 'A';
  return rank;
}
const RANK_ORDER = ['', 'C', 'B', 'A', 'S'];

export class App {
  private screens = document.getElementById('screens')!;
  private hud = document.getElementById('hud')!;
  private frame = document.getElementById('frame')!;
  private toastEl = document.getElementById('toast')!;
  private fpsEl = document.getElementById('fps')!;
  private nav = new MenuNav();
  private current: HTMLElement | null = null;
  private currentName: ScreenName = 'splash';
  private cleanup: (() => void) | null = null;
  private stageId = STAGES[0].id;
  private hudRefs: Record<string, HTMLElement> = {};
  private lastV = 0; private sway = 0;
  private rotateDismissed = false;
  private overlay: HTMLElement | null = null;
  private returnTo: ScreenName = 'main';

  constructor(private game: Game) {
    game.events = {
      onCountdown: (n) => this.onCountdown(n),
      onMiss: (c) => this.onMiss(c),
      onRespawn: (cp) => this.onRespawn(cp),
      onMissChoice: () => this.showMissChoice(),
      onArrive: (s) => this.onArrive(s),
      onPickup: (type, s) => this.onPickup(type, s),
      onHint: (k) => this.onHint(k),
      onLabel: (name) => { const pl = this.hudRefs.place; if (!pl) return; if (name) { pl.textContent = name; pl.classList.remove('hidden'); } else pl.classList.add('hidden'); },
      onHidden: (on) => { if (this.hudRefs.hidden) this.hudRefs.hidden.classList.toggle('hidden', !on || this.game.mode !== 'play'); },
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.currentName === 'game' && this.game.phase !== 'arrived') this.pause(); audio.suspendAll(true); }
      else audio.suspendAll(false);
    });
    addEventListener('keydown', (e) => {
      if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && this.currentName === 'game' && !this.overlay) { e.preventDefault(); this.pause(); }
    });
    addEventListener('resize', () => this.checkRotate());
    this.applySettings();
    this.show('splash');
  }

  applySettings() {
    const s = save.settings;
    audio.setVolume({ master: s.master, music: s.music, sfx: s.sfx });
    document.documentElement.lang = s.lang;
    document.getElementById('app')!.classList.toggle('reduced', s.reducedMotion);
    this.fpsEl.classList.toggle('hidden', !s.showFps);
    this.game.timeScale = s.assistSpeed;
  }

  toast(msg: string, ms = 1800) {
    this.toastEl.textContent = msg; this.toastEl.classList.add('on');
    clearTimeout((this.toastEl as unknown as { _t: number })._t);
    (this.toastEl as unknown as { _t: number })._t = window.setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }

  tick(dt: number) {
    this.nav.poll(dt);
    // 吊り革の揺れ（加速度）
    const v = this.game.train?.v ?? 0;
    const acc = dt > 0 ? (v - this.lastV) / dt : 0; this.lastV = v;
    this.sway += ((-acc * 6) - this.sway) * Math.min(1, dt * 3);
    const wob = Math.sin(performance.now() / 700) * Math.min(1, v / 9) * 2;
    this.frame.style.setProperty('--sway', `${(this.sway + wob).toFixed(2)}deg`);
    if (save.settings.showFps) this.fpsEl.textContent = `${this.game.fps.toFixed(0)} FPS`;
    if (this.currentName === 'game' && this.hudRefs.bar) {
      const p = this.game.progress;
      this.hudRefs.bar.style.width = `${p * 100}%`;
      this.hudRefs.train.style.left = `${p * 100}%`;
      const st = this.game.stage;
      if (this.game.phase === 'run' || this.game.phase === 'dying') this.setLcd(p > 0.88 ? 'arriving' : 'nextStop', st.to);
    }
  }

  // ===== 画面切り替え =====
  private show(name: ScreenName, param?: unknown) {
    const prev = this.current;
    this.cleanup?.(); this.cleanup = null;
    if (prev) { prev.classList.remove('in'); prev.classList.add('out'); setTimeout(() => prev.remove(), 300); }
    this.currentName = name;
    const el = this.build(name, param);
    this.current = el;
    if (el) {
      this.screens.appendChild(el);
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
      this.nav.root = el;
      setTimeout(() => this.nav.focusFirst('.autofocus'), 60);
    } else this.nav.root = null;
    this.hud.classList.toggle('hidden', name !== 'game' && name !== 'pause');
    this.checkRotate();
  }

  private build(name: ScreenName, param?: unknown): HTMLElement | null {
    this.nav.onBack = null;
    switch (name) {
      case 'splash': return this.splash();
      case 'title': return this.title();
      case 'main': return this.mainMenu();
      case 'stages': return this.stageSelect();
      case 'chars': return this.chars();
      case 'records': return this.records();
      case 'settings': return this.settings();
      case 'howto': return this.howto();
      case 'credits': return this.credits();
      case 'game': return null;
      case 'result': return this.result(param as RunStats);
    }
    return null;
  }

  private topbar(title: string, sub: string, back: () => void) {
    this.nav.onBack = back;
    return h('div', { class: 'topbar' }, btn('', back, 'icon-btn ghost', 'back', 'back'), h('div', null, h('div', { class: 'sub' }, sub), h('h2', null, title)));
  }

  private logo(cls = 'logo') {
    return h('div', { class: cls }, h('span', { class: 'ja', html: '車窓<b>ラン</b>' }), h('div', { class: 'en' }, 'WINDOW RUN'));
  }

  // ----- スプラッシュ -----
  private splash() {
    const bar = h('i');
    const el = h('div', { class: 'screen splash' },
      svg('<svg class="mark" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#16263d"/><rect x="10" y="14" width="44" height="30" rx="6" fill="#fff4e0"/><circle cx="38" cy="26" r="6" fill="#ff6a3d"/><rect x="10" y="48" width="44" height="4" rx="2" fill="#ff6a3d"/></svg>'),
      h('div', { class: 'bar' }, bar), h('div', { class: 'label' }, t('loading')));
    this.frame.style.opacity = '0';
    setTimeout(() => { bar.style.width = '40%'; }, 50);
    setTimeout(() => {
      this.loadAttract();
      bar.style.width = '100%';
      setTimeout(() => { this.frame.style.opacity = '1'; this.show('title'); }, 350);
    }, 250);
    return el;
  }

  private loadAttract() {
    const idx = Math.max(0, STAGES.findIndex((s, i) => unlocked(i) && !save.stages[s.id]?.cleared));
    this.game.load(STAGES[idx], 'attract');
    this.game.input.enabled = false;
    this.game.camBias = this.game.camBiasTarget = 9; this.game.lookBias = 3;
  }

  // ----- タイトル -----
  private title() {
    const go = () => { audio.unlock(); audio.play('start'); audio.playSong('title'); this.show('main'); };
    const el = h('div', { class: 'screen title', onclick: go },
      this.logo(),
      h('div', { class: 'tagline' }, save.settings.lang === 'ja' ? '電車の窓から、街を駆けろ。' : 'Run the city — from your train window.'),
      h('div', { class: 'press' }, matchMedia('(hover: hover)').matches ? t('pressToStart') : t('tapToStart')),
      h('div', { class: 'foot' }, h('span', null, `${VERSION} ${t('devNote')}`), h('span', null, save.settings.lang === 'ja' ? '街並み：仮生成（PLATEAU 取り込み準備中）' : 'City: procedural placeholder (PLATEAU import planned)')));
    const key = (e: KeyboardEvent) => { if (['Enter', ' ', 'Space'].includes(e.key) || e.code === 'Space') { e.preventDefault(); go(); } };
    addEventListener('keydown', key);
    let raf = 0; const padPoll = () => { const p = [...(navigator.getGamepads?.() ?? [])].find(x => x); if (p?.buttons[0]?.pressed || p?.buttons[9]?.pressed) { go(); return; } raf = requestAnimationFrame(padPoll); }; padPoll();
    this.cleanup = () => { removeEventListener('keydown', key); cancelAnimationFrame(raf); };
    audio.playSong('title');
    return el;
  }

  // ----- メインメニュー -----
  private nextStageIndex() {
    let i = STAGES.findIndex((s, k) => unlocked(k) && !save.stages[s.id]?.cleared);
    if (i < 0) i = STAGES.findIndex(s => s.id === this.stageId);
    return Math.max(0, i);
  }
  private mainMenu() {
    if (this.game.mode !== 'attract') this.loadAttract();
    audio.playSong('title');
    const ni = this.nextStageIndex();
    const ns = STAGES[ni];
    const anyPlayed = Object.keys(save.stages).length > 0;
    const rec = save.stages[ns.id];
    const tot = stageTotals(ns);
    const card = h('div', { class: 'ride-card' },
      h('div', { class: 'kicker' }, save.settings.lang === 'ja' ? `第${ni + 1}区間 · 次の乗車` : `Section ${ni + 1} · Next ride`),
      h('div', { class: 'route' }, h('div', { class: 'st' }, stName(ns.from), h('small', null, stSub(ns.from))), h('div', { class: 'line' }), h('div', { class: 'st' }, stName(ns.to), h('small', null, stSub(ns.to)))),
      h('div', { class: 'meta' },
        h('span', null, `${t('distance')} `, h('b', null, `${(ns.length / 1000).toFixed(1)} ${t('km')}`)),
        h('span', null, `${t('time')} `, h('b', null, `${t('minutes')}${fmtTime(estTime(ns))}`)),
        h('span', null, `${t('tickets')} `, h('b', null, `${rec?.bestTickets ?? 0}/${tot.tickets}`))),
      h('div', { style: 'margin-top:12px' }, btn(t('start'), () => this.startStage(ns.id), 'primary big autofocus', 'play', 'start')));
    const el = h('div', { class: 'screen main scrim' },
      h('div', { class: 'left' },
        this.logo('logo-s'),
        h('div', { class: 'menu' },
          btn(anyPlayed ? t('play') : t('playNew'), () => this.startStage(ns.id), 'primary', 'play', 'start'),
          btn(h('span', null, t('stages')), () => this.show('stages'), '', 'map'),
          btn(t('characters'), () => this.show('chars'), '', 'char'),
          btn(t('records'), () => this.show('records'), '', 'trophy'),
          btn(t('howto'), () => { if (save.firstRun) { save.firstRun = false; persist(); } this.show('howto'); }, '', 'help'),
          btn(t('settings'), () => { this.returnTo = 'main'; this.show('settings'); }, '', 'gear'),
          btn(t('credits'), () => this.show('credits'), '', 'info'))),
      h('div', { class: 'right' }, card));
    this.nav.onBack = () => this.show('title');
    if (save.firstRun) { const hb = el.querySelectorAll('.menu .btn')[4]; hb?.appendChild(h('span', { class: 'badge-new' }, 'NEW')); }
    return el;
  }

  // ----- ステージ選択（環状ルート図）-----
  private stageSelect() {
    let sel = STAGES.findIndex(s => s.id === this.stageId); if (sel < 0 || !unlocked(sel)) sel = this.nextStageIndex();
    const N = LOOP_STATIONS.length;
    const pos = (i: number) => { const a = -Math.PI / 2 - (i / N) * Math.PI * 2; return [50 + Math.cos(a) * 36, 50 + Math.sin(a) * 36]; };
    const mapSvg = () => {
      let s = `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="36" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="3"/>`;
      STAGES.forEach((st, i) => {
        const a = LOOP_STATIONS.findIndex(x => x.id === st.from), b = LOOP_STATIONS.findIndex(x => x.id === st.to);
        const [x0, y0] = pos(a), [x1, y1] = pos(b);
        const col = i === sel ? '#ff6a3d' : unlocked(i) ? (save.stages[st.id]?.cleared ? '#5ad19a' : '#ffd34d') : 'rgba(255,255,255,.25)';
        s += `<path d="M${x0} ${y0} A36 36 0 0 0 ${x1} ${y1}" fill="none" stroke="${col}" stroke-width="${i === sel ? 4.5 : 3.2}" stroke-linecap="round">${i === sel ? '<animate attributeName="stroke-opacity" values="1;.55;1" dur="1.4s" repeatCount="indefinite"/>' : ''}</path>`;
      });
      LOOP_STATIONS.forEach((st, i) => {
        const [x, y] = pos(i);
        const major = i <= 3 || i === LOOP_STATIONS.length - 1 && false;
        const a = -Math.PI / 2 - (i / N) * Math.PI * 2;
        const lx = 50 + Math.cos(a) * 44, ly = 50 + Math.sin(a) * 44;
        const anchor = Math.abs(Math.cos(a)) < 0.3 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
        s += `<circle cx="${x}" cy="${y}" r="${major ? 1.9 : 1.2}" fill="${major ? '#fff4e0' : '#0e1a2b'}" stroke="${major ? '#0e1a2b' : 'rgba(255,255,255,.45)'}" stroke-width=".6"/>`;
        s += `<text x="${lx}" y="${ly + 1.2}" font-size="${major ? 4.6 : 2.8}" font-weight="${major ? 800 : 600}" fill="${major ? '#fff4e0' : 'rgba(255,244,224,.5)'}" text-anchor="${anchor}">${save.settings.lang === 'ja' ? st.ja : st.en}</text>`;
      });
      const cs = STAGES[sel]; const [tx, ty] = pos(LOOP_STATIONS.findIndex(x => x.id === cs.from));
      s += `<g transform="translate(${tx} ${ty})"><rect x="-3.2" y="-2" width="6.4" height="4" rx="1.2" fill="#ff6a3d" stroke="#fff" stroke-width=".6"/></g>`;
      s += `<text x="50" y="49" font-size="4" font-weight="900" fill="#fff4e0" text-anchor="middle">${t('loopMap')}</text><text x="50" y="55" font-size="2.6" fill="rgba(255,244,224,.6)" text-anchor="middle">${LOOP_STATIONS.length} ${save.settings.lang === 'ja' ? '駅' : 'stations'}</text></svg>`;
      return s;
    };
    const map = h('div', { class: 'loopmap' });
    const list = h('div', { class: 'stage-list' });
    const departBtn = btn(t('start'), () => this.startStage(STAGES[sel].id), 'primary big', 'play', 'start');
    const lockmsg = h('span', { class: 'lockmsg' });
    const render = () => {
      map.innerHTML = mapSvg();
      list.innerHTML = '';
      STAGES.forEach((st, i) => {
        const rec = save.stages[st.id]; const tot = stageTotals(st); const ok = unlocked(i);
        const card = h('div', { class: `stage-card ${i === sel ? 'sel' : ''} ${ok ? '' : 'locked'}`, tabindex: '0', role: 'button',
          onclick: () => { if (sel !== i) { sel = i; audio.play('move'); this.stageId = st.id; render(); (list.children[i] as HTMLElement)?.focus({ preventScroll: true }); } else if (ok) this.startStage(st.id); } },
          h('div', { class: 'no' }, String(i + 1)),
          h('div', { class: 'info' },
            h('div', { class: 'name' }, stName(st.from), h('span', { class: 'arrow' }, '→'), stName(st.to)),
            h('div', { class: 'meta' },
              h('span', null, h('i', { class: `tod ${st.timeOfDay}` }), `${(st.length / 1000).toFixed(1)}${t('km')} · ${t('minutes')}${fmtTime(estTime(st))}`),
              h('span', { style: 'color:#ffd34d;letter-spacing:1px' }, stars(st.difficulty)),
              ok ? h('span', null, `${t('tickets')} `, h('b', null, `${rec?.bestTickets ?? 0}/${tot.tickets}`)) : h('span', null, icon('lock'), ` ${t('locked')}`),
              ok ? h('span', { class: 'stamps' }, ...(rec?.stamps ?? [false, false, false]).map(s => h('i', { class: s ? 'on' : '' }))) : null)),
          h('div', { class: `rank-badge ${rec?.bestRank ?? ''}` }, rec?.bestRank || '—'));
        list.appendChild(card);
      });
      const more = h('div', { class: 'stage-card locked' }, h('div', { class: 'no' }, '…'), h('div', { class: 'info' }, h('div', { class: 'name' }, save.settings.lang === 'ja' ? `${stName('nishikujo')} → ${stName('osaka')}（一周）` : `${stName('nishikujo')} → ${stName('osaka')} (full loop)`), h('div', { class: 'meta' }, t('comingSoon'))));
      list.appendChild(more);
      // 非公開ステージ（個人利用データ。非公開ビルドにのみ存在）
      if (EXTRA_STAGES.length) {
        list.appendChild(h('div', { class: 'stage-sep' }, save.settings.lang === 'ja' ? 'とくべつ便（非公開）' : 'SPECIAL (PRIVATE)'));
        for (const st of EXTRA_STAGES) {
          const rec = save.stages[st.id]; const tot = stageTotals(st);
          list.appendChild(h('div', { class: 'stage-card special', tabindex: '0', role: 'button', onclick: () => this.startStage(st.id) },
            h('div', { class: 'no' }, '★'),
            h('div', { class: 'info' },
              h('div', { class: 'name' }, stName(st.from), h('span', { class: 'arrow' }, '→'), stName(st.to)),
              h('div', { class: 'meta' },
                h('span', null, `${(st.length / 1000).toFixed(1)}${t('km')}`),
                h('span', null, `${t('tickets')} `, h('b', null, `${rec?.bestTickets ?? 0}/${tot.tickets}`)),
                h('span', { style: 'opacity:.7' }, st.privateNote ?? ''))),
            h('div', { class: `rank-badge ${rec?.bestRank ?? ''}` }, rec?.bestRank || '—')));
        }
      }
      const ok = unlocked(sel);
      (departBtn as HTMLButtonElement).disabled = !ok;
      lockmsg.textContent = ok ? '' : t('stageLocked');
    };
    render();
    const el = h('div', { class: 'screen stages scrim-full pad' },
      this.topbar(t('selectStage'), t('stages'), () => this.show('main')),
      h('div', { class: 'body' }, map, list),
      h('div', { class: 'footer' }, lockmsg, departBtn));
    setTimeout(() => (list.children[sel] as HTMLElement)?.focus?.({ preventScroll: true }), 80);
    return el;
  }

  // ----- キャラクター -----
  private chars() {
    const stage = h('div', { class: 'char-stage' });
    const loading = h('div', { class: 'char-loading hidden' }, save.settings.lang === 'ja' ? '読み込み中…' : 'Loading…');
    stage.appendChild(loading);
    const ja = save.settings.lang === 'ja';
    const silhouette = '<svg viewBox="0 0 24 24" fill="rgba(255,255,255,.25)"><circle cx="12" cy="7" r="4.5"/><path d="M4 22c.5-5 3.5-8 8-8s7.5 3 8 8z"/></svg>';
    const hakobiIcon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="6" fill="#ffd9b8"/><path d="M6 8a6 6 0 0 1 12 0z" fill="#1f3b5c"/><rect x="7" y="15" width="10" height="7" rx="3" fill="#ff5a36"/></svg>';
    const vrmIcon = (letter: string) => `<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="5.5" fill="#ffe3d2"/><path d="M5.8 9.5c0-4.6 2.8-7 6.2-7s6.2 2.4 6.2 7c-1-2.6-3.3-3.6-6.2-3.6S6.8 6.9 5.8 9.5z" fill="#5a3a5e"/><rect x="6.5" y="15" width="11" height="7" rx="3.5" fill="#6cc3d5"/><text x="12" y="21" font-size="5.5" font-weight="900" text-anchor="middle" fill="#0e1a2b">${letter}</text></svg>`;
    const name = h('h3', null), desc = h('p', null), kicker = h('div', { class: 'kicker' });
    const info = () => {
      const d = AVATARS.find(a => a.id === save.character) ?? AVATARS[0];
      if (d.id === 'hakobi') { kicker.textContent = 'COURIER'; name.textContent = t('charName'); desc.textContent = t('charDesc'); }
      else { kicker.textContent = 'ORIGINAL'; name.textContent = ja ? d.ja : d.en; desc.textContent = ja ? 'あなたの VRM モデル。ふろしきを広げて滑空できる。（非公開ビルドだけのキャラクター）' : 'Your own VRM model. Opens a furoshiki to glide. (Private build only)'; }
    };
    let pv: CharacterPreview | null = null;
    const slots = h('div', { class: 'char-slots' });
    const renderSlots = () => {
      slots.innerHTML = '';
      AVATARS.forEach((d, i) => {
        const el = h('div', { class: `char-slot ${save.character === d.id ? 'on' : ''}`, tabindex: '0', role: 'button', 'aria-label': ja ? d.ja : d.en,
          onclick: () => { if (save.character === d.id) return; save.character = d.id; persist(); audio.play('select'); renderSlots(); info(); pv?.setAvatar(d.id, on => loading.classList.toggle('hidden', !on)); this.game.useAvatar(d.id).catch(() => { /* 標準キャラのまま */ }); } },
          svg(d.id === 'hakobi' ? hakobiIcon : vrmIcon((d.en.match(/\b([A-Z])$/)?.[1]) ?? String.fromCharCode(64 + i))));
        slots.appendChild(el);
      });
      for (let k = AVATARS.length; k < 4; k++) slots.appendChild(h('div', { class: 'char-slot' }, svg(silhouette)));
    };
    info(); renderSlots();
    const el = h('div', { class: 'screen chars scrim-full pad' },
      this.topbar(t('characters'), 'CHARACTERS', () => this.show('main')),
      h('div', { class: 'body' }, stage,
        h('div', { class: 'char-info' },
          kicker, name, desc,
          h('div', { class: 'ability' }, h('div', { class: 'k' }, t('ability')), h('div', { class: 'n' }, t('abilityName')), h('div', { style: 'color:var(--muted);font-size:14px' }, t('abilityDesc'))),
          slots,
          AVATARS.length > 1 ? null : h('div', { style: 'color:var(--muted);font-size:12px' }, ja ? '新しいキャラクターは今後のアップデートで追加予定です。' : 'More characters are coming in future updates.'))));
    setTimeout(() => {
      if (!stage.isConnected) return;
      pv = new CharacterPreview(stage);
      if (save.character !== 'hakobi') pv.setAvatar(save.character, on => loading.classList.toggle('hidden', !on));
    }, 50);
    this.cleanup = () => pv?.dispose();
    return el;
  }

  // ----- 記録 -----
  private records() {
    const tot = Object.values(save.stages).reduce((a, r) => a + r.bestTickets, 0);
    const el = h('div', { class: 'screen records scrim-full pad' },
      this.topbar(t('records'), 'RECORDS', () => this.show('main')),
      h('div', { class: 'scroll' },
        h('div', { class: 'total' }, h('div', null, h('span', null, t('totalTickets')), String(tot)), h('div', null, h('span', null, t('stampsL')), String(Object.values(save.stages).reduce((a, r) => a + r.stamps.filter(Boolean).length, 0)))),
        h('table', { class: 'rec' },
          h('tr', null, ...[t('stageList'), t('rank'), t('tickets'), t('stampsL'), t('clears'), t('plays'), t('misses')].map(x => h('th', null, x))),
          ...STAGES.map((st, i) => {
            const r = save.stages[st.id]; const tt = stageTotals(st);
            return h('tr', null,
              h('td', null, `${i + 1}. ${stName(st.from)} → ${stName(st.to)}`),
              h('td', null, h('span', { class: `rank-badge ${r?.bestRank ?? ''}`, style: 'width:30px;height:30px;font-size:15px;display:inline-grid' }, r?.bestRank || '—')),
              h('td', null, `${r?.bestTickets ?? 0} / ${tt.tickets}`),
              h('td', null, h('span', { class: 'stamps' }, ...(r?.stamps ?? [false, false, false]).map(s => h('i', { class: s ? 'on' : '' })))),
              h('td', null, String(r?.clears ?? 0)), h('td', null, String(r?.plays ?? 0)), h('td', null, String(r?.misses ?? 0)));
          }))));
    return el;
  }

  // ----- 設定 -----
  private settings() {
    const s = save.settings;
    const upd = () => { persist(); this.applySettings(); };
    const slider = (k: 'master' | 'music' | 'sfx') => {
      const inp = h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(s[k] * 100)), class: 'slider', 'aria-label': t(k) }) as HTMLInputElement;
      const paint = () => inp.style.setProperty('--v', inp.value + '%');
      paint();
      inp.addEventListener('input', () => { s[k] = Number(inp.value) / 100; paint(); upd(); });
      inp.addEventListener('change', () => audio.play(k === 'music' ? 'select' : 'ticket', 3));
      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      return inp;
    };
    const seg = <T extends string | number>(opts: [T, string][], get: () => T, set: (v: T) => void) => {
      const wrap = h('div', { class: 'seg', role: 'radiogroup' });
      const paint = () => [...wrap.children].forEach((c, i) => c.classList.toggle('on', opts[i][0] === get()));
      opts.forEach(([v, label]) => wrap.appendChild(h('button', { onclick: () => { set(v); audio.play('move'); paint(); upd(); } }, label)));
      paint();
      return wrap;
    };
    const toggle = (get: () => boolean, set: (v: boolean) => void, label: string) => {
      const b = h('button', { class: 'toggle' + (get() ? ' on' : ''), role: 'switch', 'aria-label': label, 'aria-checked': String(get()),
        onclick: () => { set(!get()); b.classList.toggle('on', get()); b.setAttribute('aria-checked', String(get())); audio.play('move'); upd(); } });
      return b;
    };
    const row = (label: string, ctl: HTMLElement) => h('div', { class: 'row' }, h('span', null, label), ctl);
    const back = () => this.returnTo === 'pause' ? this.backToPause() : this.show('main');
    const el = h('div', { class: 'screen settings scrim-full pad' },
      this.topbar(t('settings'), 'SETTINGS', back),
      h('div', { class: 'scroll' }, h('div', { class: 'set-grid' },
        h('div', { class: 'set-sec' }, h('h3', null, t('sectionAudio')), row(t('master'), slider('master')), row(t('music'), slider('music')), row(t('sfx'), slider('sfx'))),
        h('div', { class: 'set-sec' }, h('h3', null, t('sectionDisplay')),
          row(t('quality'), seg([['low', t('low')], ['medium', t('medium')], ['high', t('high')]], () => s.quality, v => { s.quality = v; this.game.applyQuality(); })),
          row(t('lang'), seg([['ja', '日本語'], ['en', 'English']], () => s.lang, v => { s.lang = v; persist(); this.applySettings(); this.show('settings'); })),
          row(t('reduced'), toggle(() => s.reducedMotion, v => s.reducedMotion = v, t('reduced'))),
          row(t('fps'), toggle(() => s.showFps, v => s.showFps = v, t('fps')))),
        h('div', { class: 'set-sec' }, h('h3', null, t('sectionControls')),
          row(t('buttonSide'), seg([['anywhere', t('anywhere')], ['right', t('rightHalf')], ['left', t('leftHalf')]], () => s.buttonSide, v => s.buttonSide = v)),
          row(t('hints'), toggle(() => s.hints, v => s.hints = v, t('hints')))),
        h('div', { class: 'set-sec' }, h('h3', null, t('sectionAssist')),
          row(t('assistCp'), toggle(() => s.assistCheckpoints, v => s.assistCheckpoints = v, t('assistCp'))),
          row(t('assistSpeed'), seg([[1, '100%'], [0.85, '85%'], [0.7, '70%']], () => s.assistSpeed, v => s.assistSpeed = v as 1 | 0.85 | 0.7)),
          h('div', { style: 'color:var(--muted);font-size:12px;padding-top:4px' }, save.settings.lang === 'ja' ? 'アシスト使用中は最高ランクSになりません（中間地点使用時）。' : 'Using checkpoints caps the rank at A.')),
        this.returnTo === 'main' ? h('div', { class: 'set-sec' }, h('h3', null, t('sectionData')),
          row(t('resetData'), btn(t('resetData'), () => this.confirm(t('resetConfirm'), () => { resetSave(); this.applySettings(); this.toast('OK'); this.show('settings'); }), 'danger', undefined, 'back'))) : null)));
    return el;
  }

  private confirm(msg: string, yes: () => void) {
    const m = h('div', { class: 'modal', onclick: (e: Event) => { if (e.target === m) m.remove(); } },
      h('div', { class: 'panel' }, h('p', null, msg), h('div', { class: 'acts' }, btn(t('no'), () => { m.remove(); prevBack && (this.nav.onBack = prevBack); }, 'ghost autofocus', undefined, 'back'), btn(t('yes'), () => { m.remove(); yes(); }, 'danger'))));
    const prevBack = this.nav.onBack;
    this.nav.onBack = () => { m.remove(); this.nav.onBack = prevBack; };
    this.current?.appendChild(m);
    setTimeout(() => (m.querySelector('.autofocus') as HTMLElement)?.focus(), 30);
  }

  // ----- あそびかた -----
  private howto() {
    let page = 0;
    const pages: [Key, Key, string][] = [
      ['howTitle1', 'howBody1', this.artWindow()], ['howTitle2', 'howBody2', this.artJump()], ['howTitle3', 'howBody3', this.artGlide()],
      ['howTitle4', 'howBody4', this.artShadow()], ['howTitle5', 'howBody5', this.artGoal()],
    ];
    const wrap = h('div', { class: 'how-wrap' });
    const dots = h('div', { class: 'dots' });
    const prevB = btn('', () => go(-1), 'icon-btn ghost', 'back', 'move');
    const nextB = btn('', () => go(1), 'icon-btn', 'next', 'move');
    const render = () => {
      const [tk, bk, art] = pages[page];
      wrap.innerHTML = '';
      wrap.append(prevB, h('div', { class: 'how-card' }, h('div', { class: 'art', html: art }), h('div', null, h('div', { class: 'kicker' }, `${page + 1} / ${pages.length}`), h('h3', null, t(tk)), h('p', null, t(bk)))), nextB);
      dots.innerHTML = ''; pages.forEach((_, i) => dots.appendChild(h('i', { class: i === page ? 'on' : '' })));
      (prevB as HTMLButtonElement).disabled = page === 0;
    };
    const go = (d: number) => { if (page + d >= pages.length) { this.show('main'); return; } page = Math.max(0, page + d); render(); };
    render();
    let sx = 0;
    const el = h('div', { class: 'screen howto scrim-full pad' }, this.topbar(t('howto'), 'HOW TO PLAY', () => this.show('main')), wrap, dots, h('div', { class: 'kbd' }, t('keyboard')));
    el.addEventListener('pointerdown', (e) => { sx = e.clientX; });
    el.addEventListener('pointerup', (e) => { const d = e.clientX - sx; if (Math.abs(d) > 60) go(d < 0 ? 1 : -1); });
    return el;
  }
  private artBase(inner: string) {
    return `<svg viewBox="0 0 160 120" width="100%" height="100%" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b9be0"/><stop offset="1" stop-color="#f7dcc0"/></linearGradient></defs><rect width="160" height="120" fill="url(#sk)"/>
      <rect x="0" y="70" width="40" height="50" fill="#d8cfc0"/><rect x="52" y="78" width="46" height="42" fill="#bfc2c4"/><rect x="110" y="64" width="50" height="56" fill="#c9b79c"/>
      ${[8, 20, 30].map(x => `<rect x="${x}" y="80" width="6" height="8" fill="#43566b"/><rect x="${x}" y="96" width="6" height="8" fill="#43566b"/>`).join('')}${inner}</svg>`;
  }
  private hakobiSvg(x: number, y: number, s = 1, extra = '') {
    return `<g transform="translate(${x} ${y}) scale(${s})">${extra}<rect x="-5" y="-16" width="10" height="11" rx="4" fill="#ff5a36" stroke="#161a22" stroke-width="1.2"/><circle cx="0" cy="-21" r="6" fill="#ffd9b8" stroke="#161a22" stroke-width="1.2"/><path d="M-6 -22a6 6 0 0 1 12 0z" fill="#1f3b5c"/><circle cx="-6" cy="-12" r="4.5" fill="#2f9e57" stroke="#161a22" stroke-width="1"/><rect x="-4" y="-6" width="3" height="6" fill="#1f3b5c"/><rect x="1" y="-6" width="3" height="6" fill="#1f3b5c"/></g>`;
  }
  private artWindow() { return this.artBase(`${this.hakobiSvg(70, 78)}<rect x="0" y="0" width="160" height="120" fill="none" stroke="#e4dfd3" stroke-width="16" rx="14"/><circle cx="32" cy="10" r="4" fill="none" stroke="#ffb84d" stroke-width="2"/><circle cx="128" cy="10" r="4" fill="none" stroke="#ffb84d" stroke-width="2"/>`); }
  private artJump() { return this.artBase(`<path d="M40 70 Q70 25 100 78" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="4 4"/><path d="M66 45 Q86 10 104 40" fill="none" stroke="#ffd34d" stroke-width="2" stroke-dasharray="4 4"/>${this.hakobiSvg(66, 48)}<text x="72" y="16" font-size="12" font-weight="900" fill="#fff4e0">×2</text>`); }
  private artGlide() { return this.artBase(`<path d="M50 34 Q80 14 110 34 Z" fill="#2f9e57" stroke="#161a22" stroke-width="1.5"/><line x1="54" y1="33" x2="76" y2="52" stroke="#161a22"/><line x1="106" y1="33" x2="84" y2="52" stroke="#161a22"/>${this.hakobiSvg(80, 70)}<path d="M80 72 L80 100" stroke="#fff" stroke-width="2" stroke-dasharray="3 4"/>`); }
  private artShadow() { return this.artBase(`${this.hakobiSvg(76, 50)}<ellipse cx="76" cy="78" rx="10" ry="3" fill="rgba(0,0,0,.45)" stroke="#fff4e0" stroke-width="1.2"/><line x1="76" y1="52" x2="76" y2="76" stroke="#fff4e0" stroke-dasharray="2 3"/>`); }
  private artGoal() { return this.artBase(`<rect x="100" y="40" width="54" height="16" fill="#fbfbf7" stroke="#1f3b5c" stroke-width="2"/><text x="127" y="52" font-size="10" font-weight="900" text-anchor="middle" fill="#1b1b1b">ふくしま</text>${this.hakobiSvg(70, 70)}<rect x="40" y="40" width="10" height="7" rx="1" fill="#ffd34d" stroke="#b5651d"/><rect x="54" y="34" width="10" height="7" rx="1" fill="#ffd34d" stroke="#b5651d"/>`); }

  // ----- クレジット -----
  private credits() {
    const ja = save.settings.lang === 'ja';
    const el = h('div', { class: 'screen credits scrim-full pad' },
      this.topbar(t('credits'), 'CREDITS & LICENSES', () => this.show('main')),
      h('div', { class: 'scroll' },
        h('div', { class: 'credit-sec' }, h('h3', null, ja ? 'ゲーム' : 'GAME'), h('div', null, `車窓ラン WINDOW RUN ${VERSION} (${t('devNote')})`),
          h('div', { style: 'color:var(--muted)' }, ja ? '企画・設計・プログラム・グラフィック・サウンド：開発チーム（AI支援開発）' : 'Design, code, graphics and sound: dev team (AI-assisted)')),
        h('div', { class: 'credit-sec' }, h('h3', null, t('dataTitle')), h('p', { style: 'margin:0 0 8px' }, t('dataNote')),
          h('table', null,
            h('tr', null, h('th', null, ja ? 'データ' : 'Data'), h('th', null, ja ? 'ライセンス' : 'License'), h('th', null, ja ? '状態' : 'Status')),
            h('tr', null, h('td', null, ja ? '3D都市モデル（Project PLATEAU）国土交通省' : '3D city model (Project PLATEAU), MLIT Japan'), h('td', null, ja ? '政府標準利用規約 / CC BY 4.0 互換' : 'Gov. standard terms / CC BY 4.0 compatible'), h('td', null, h('span', { class: 'pill plan' }, ja ? '取り込み準備中' : 'Planned'))),
            h('tr', null, h('td', null, '© OpenStreetMap contributors'), h('td', null, 'ODbL 1.0'), h('td', null, h('span', { class: 'pill ref' }, ja ? '参照のみ（未同梱）' : 'Reference only'))),
            h('tr', null, h('td', null, ja ? '駅名・駅順・駅間距離' : 'Station names, order, distances'), h('td', null, ja ? '事実情報' : 'Factual'), h('td', null, h('span', { class: 'pill use' }, ja ? '使用中' : 'In use'))))),
        h('div', { class: 'credit-sec' }, h('h3', null, ja ? 'ソフトウェア' : 'SOFTWARE'),
          h('div', null, 'three.js — MIT License © 2010-2024 three.js authors'), h('div', null, 'Vite — MIT License')),
        h('div', { class: 'credit-sec' }, h('h3', null, ja ? 'サウンド・フォント' : 'SOUND & FONTS'),
          h('div', null, ja ? 'BGM・効果音：すべてゲーム内でリアルタイム合成したオリジナル' : 'Music and SFX: original, synthesized in real time'),
          h('div', null, ja ? 'フォント：端末のシステムフォント' : 'Fonts: device system fonts')),
        h('div', { class: 'credit-sec' }, h('h3', null, ja ? 'おことわり' : 'DISCLAIMER'),
          h('div', null, ja ? '本作はフィクションです。実在の鉄道事業者・企業・店舗とは関係ありません。車両・看板・広告・ロゴはすべて架空のデザインです。' : 'This is a work of fiction, not affiliated with any railway operator, company or store. Trains, signs, ads and logos are fictional designs.'))));
    return el;
  }

  // ===== ゲーム =====
  startStage(id: string) {
    this.stageId = id;
    const st = findStage(id);
    audio.unlock();
    const fade = h('div', { class: 'fadeblack' }); document.getElementById('app')!.appendChild(fade);
    requestAnimationFrame(() => fade.classList.add('on'));
    setTimeout(() => {
      this.show('game');
      this.buildHud(st);
      this.game.load(st, 'play');
      this.game.camBias = this.game.camBiasTarget = 0; this.game.lookBias = 1.2;
      this.game.paused = false;
      this.game.input.enabled = true;
      const r = record(st.id); r.plays++; persist();
      audio.playSong(st.timeOfDay === 'night' ? 'night' : st.timeOfDay === 'sunset' ? 'sunset' : 'morning');
      fade.classList.remove('on');
      setTimeout(() => fade.remove(), 300);
    }, 220);
  }

  private buildHud(st: StageData) {
    this.hud.innerHTML = '';
    const bar = h('i'), train = h('b');
    const lbl = h('span', { class: 'lbl' }), nm = h('span', { class: 'nm' });
    const tk = h('span', null, '0'), tkChip = h('div', { class: 'chip' }, h('span', { class: 'tk' }), tk);
    const stamps = h('span', { class: 'stamps' }, ...st.items.filter(i => i.type === 'stamp').map(() => h('i')));
    const stampChip = h('div', { class: 'chip', style: 'padding:6px 10px' }, stamps);
    const pauseBtn = h('button', { class: 'btn icon-btn pause', 'data-noinput': '', 'aria-label': t('paused'), onclick: (e: Event) => { e.stopPropagation(); this.pause(); }, html: '' });
    pauseBtn.appendChild(svg('<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>'));
    pauseBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    const center = h('div', { class: 'countdown' });
    const hint = h('div', { class: 'hint hidden' });
    const hidden = h('div', { class: 'hidden-ind hidden' }, save.settings.lang === 'ja' ? '◐ 建物の陰を通過中' : '◐ Behind a building');
    const place = h('div', { class: 'place-ind hidden' });
    this.hud.append(h('div', { class: 'lcd' }, lbl, nm, h('div', { class: 'prog' }, bar, train)), h('div', { class: 'counters' }, tkChip, stampChip), pauseBtn, center, hint, hidden, place);
    this.hudRefs = { bar, train, lbl, nm, tk, tkChip, stamps, center, hint, hidden, place };
    this.setLcd('departing', st.from);
  }
  private lcdKey = '';
  private setLcd(kind: 'nextStop' | 'arriving' | 'departing' | 'arrived', id: string) {
    const k = kind + id + save.settings.lang;
    if (k === this.lcdKey || !this.hudRefs.lbl) return; this.lcdKey = k;
    const ja = save.settings.lang === 'ja';
    const s = stationById(id);
    if (kind === 'arrived') { this.hudRefs.lbl.textContent = ''; this.hudRefs.nm.innerHTML = ja ? `${s.ja}<small>に到着</small>` : `${s.en}<small>ARRIVED</small>`; return; }
    this.hudRefs.lbl.textContent = t(kind as Key);
    this.hudRefs.nm.innerHTML = kind === 'departing' ? (ja ? `${s.ja}<small>${s.en}</small>` : `${s.en}<small>${s.ja}</small>`) : (ja ? `${s.ja}<small>${s.en}</small>` : `${s.en}<small>${s.ja}</small>`);
  }

  private onCountdown(n: number) {
    const c = this.hudRefs.center; if (!c) return;
    const first = this.game.stats.misses === 0 && this.game.train.s === 0;
    if (n < 0) { c.innerHTML = ''; c.appendChild(h('div', { class: 'big' }, t('go'))); audio.play('go'); setTimeout(() => { if (c.textContent === t('go')) c.innerHTML = ''; }, 600); return; }
    if (first && n === 2) { audio.play('chime'); c.innerHTML = ''; c.appendChild(h('div', { class: 'small' }, t('doorsClose'))); }
    else if (n >= 1) { c.innerHTML = ''; c.appendChild(h('div', { class: 'big' }, t('ready'))); if (!first) audio.play('count'); }
  }
  private onMiss(cause: string) {
    if (this.game.mode !== 'play') return;
    const app = document.getElementById('app')!;
    const fl = h('div', { class: 'missflash' }), w = h('div', { class: 'missword' }, t('miss'), h('small', null, cause === 'left_behind' ? t('missLeft') : t('missFall')));
    this.hud.append(fl, w);
    const fade = h('div', { class: 'fadeblack' }); app.appendChild(fade);
    setTimeout(() => fade.classList.add('on'), 640);
    setTimeout(() => { fl.remove(); w.remove(); }, 900);
    setTimeout(() => { fade.classList.remove('on'); setTimeout(() => fade.remove(), 250); }, 900);
    const r = record(this.game.stage.id); r.misses++; persist();
    this.hudRefs.hint?.classList.add('hidden');
  }
  private onRespawn(cp: boolean) {
    if (this.game.mode !== 'play') return;
    this.updateCounters(this.game.stats);
    if (cp) this.toast(t('checkpoint'), 1200);
  }
  /** ミス後の選択（テスト用：続きから／最初から） */
  private showMissChoice() {
    if (this.currentName !== 'game') return;
    this.game.input.enabled = false; this.game.input.clear();
    const after = () => {
      this.closeOverlay();
      this.updateCounters(this.game.stats);
      this.game.input.enabled = true; this.game.input.clear();
      this.hudRefs.hint?.classList.add('hidden');
      audio.play('select');
    };
    const cont = () => { this.game.continueFromMiss(); after(); };
    const el = h('div', { class: 'screen center scrim-full in miss-choice', style: 'z-index:5' },
      h('div', { class: 'panel pause-panel' },
        h('div', { class: 'kicker' }, `${t('miss')} · ${Math.round(this.game.progress * 100)}%`),
        h('h2', null, t('contMiss') + '？'),
        btn(t('contMiss'), cont, 'primary big autofocus', 'play'),
        btn(t('fromStart'), () => { this.game.reset(false); after(); }, '', 'retry'),
        btn(t('quit'), () => { this.closeOverlay(); this.quitToMenu(); }, 'ghost', 'home', 'back'),
        h('div', { style: 'color:var(--muted);font-size:12px;padding-top:6px' }, t('missTest'))));
    this.overlay = el;
    document.getElementById('screens')!.appendChild(el);
    this.nav.root = el; this.nav.onBack = cont;
    setTimeout(() => this.nav.focusFirst('.autofocus'), 30);
  }
  private onPickup(_type: string, s: RunStats) { if (this.game.mode === 'play') this.updateCounters(s, true); }
  private updateCounters(s: RunStats, bump = false) {
    if (!this.hudRefs.tk) return;
    this.hudRefs.tk.textContent = String(s.tickets);
    [...this.hudRefs.stamps.children].forEach((c, i) => c.classList.toggle('on', !!s.stamps[i]));
    if (bump) { this.hudRefs.tkChip.classList.remove('bump'); void this.hudRefs.tkChip.offsetWidth; this.hudRefs.tkChip.classList.add('bump'); }
  }
  private onHint(k: string | null) {
    const el = this.hudRefs.hint; if (!el) return;
    if (!k) { el.classList.add('hidden'); return; }
    el.innerHTML = ''; el.append(h('span', { class: 'tapicon' }), t(k as Key)); el.classList.remove('hidden');
  }
  private onArrive(s: RunStats) {
    this.game.input.enabled = false;
    this.setLcd('arrived', this.game.stage.to);
    audio.play('clear'); audio.playSong('none');
    setTimeout(() => audio.play('door'), 900);
    setTimeout(() => { if (this.currentName === 'game') this.show('result', s); }, 1500);
  }

  pause() {
    if (this.currentName !== 'game' || this.overlay) return;
    this.game.paused = true; this.game.input.enabled = false; this.game.input.clear();
    audio.play('back');
    this.showPause();
  }
  private showPause() {
    const st = this.game.stage;
    const el = h('div', { class: 'screen center scrim-full in', style: 'z-index:5' },
      h('div', { class: 'panel pause-panel' },
        h('div', { class: 'kicker' }, `${stName(st.from)} → ${stName(st.to)} · ${Math.round(this.game.progress * 100)}%`),
        h('h2', null, t('paused2')),
        btn(t('resume'), () => this.resume(), 'primary big autofocus', 'play'),
        btn(t('restart'), () => { this.closeOverlay(); this.game.stats.misses = 0; this.game.reset(false); this.updateCounters(this.game.stats); this.game.paused = false; this.game.input.enabled = true; this.hudRefs.hint?.classList.add('hidden'); }, '', 'retry'),
        btn(t('settings'), () => { this.closeOverlay(); this.returnTo = 'pause'; this.openSettingsOverlay(); }, '', 'gear'),
        btn(t('quit'), () => { this.closeOverlay(); this.quitToMenu(); }, 'ghost', 'home', 'back')));
    this.overlay = el;
    document.getElementById('screens')!.appendChild(el);
    this.nav.root = el; this.nav.onBack = () => this.resume();
    setTimeout(() => this.nav.focusFirst('.autofocus'), 30);
  }
  private openSettingsOverlay() {
    const el = this.settings(); el.classList.add('in'); el.style.zIndex = '6';
    this.overlay = el; document.getElementById('screens')!.appendChild(el); this.nav.root = el;
  }
  private backToPause() { this.closeOverlay(); this.returnTo = 'main'; this.showPause(); }
  private closeOverlay() { this.overlay?.remove(); this.overlay = null; this.nav.root = null; }
  private resume() {
    this.closeOverlay();
    this.game.paused = false; this.game.input.enabled = true; this.game.input.clear();
    audio.play('select');
  }
  private quitToMenu() {
    this.game.paused = false;
    this.show('main');
  }

  // ----- リザルト -----
  private result(s: RunStats) {
    const st = this.game.stage;
    const tot = stageTotals(st);
    const rank = computeRank(st, s);
    const r = record(st.id);
    const prevRank = r.bestRank, prevTickets = r.bestTickets;
    const wasCleared = r.cleared;
    r.cleared = true; r.clears++;
    const newBest = s.tickets > prevTickets || RANK_ORDER.indexOf(rank) > RANK_ORDER.indexOf(prevRank);
    r.bestTickets = Math.max(r.bestTickets, s.tickets);
    if (RANK_ORDER.indexOf(rank) > RANK_ORDER.indexOf(prevRank)) r.bestRank = rank;
    r.stamps = r.stamps.map((v, i) => v || !!s.stamps[i]);
    persist();
    const idx = stageIndex(st.id);
    const nextSt = idx >= 0 ? STAGES[idx + 1] : undefined;
    const newlyUnlocked = !wasCleared && !!nextSt;
    audio.playSong('result');
    setTimeout(() => audio.play(rank === 'S' ? 'rankS' : 'select'), 900);
    const ja = save.settings.lang === 'ja';
    const s2 = stationById(st.to);
    const tkEl = h('dd', null, `0 / ${tot.tickets}`);
    const el = h('div', { class: 'screen result scrim-full pad' },
      h('div', { class: 'arrive' },
        h('div', { class: 'sign' }, h('div', { class: 'stamp-mark' }, t('stageClear')),
          h('div', { class: 'ja' }, ja ? s2.ja : s2.en), h('div', { class: 'en' }, ja ? `${s2.kana}  ${s2.en.toUpperCase()}` : s2.ja),
          h('div', { class: 'band' }, `${stName(st.from)} → ${stName(st.to)}`))),
      h('div', { class: 'stats panel' },
        h('div', { class: 'rank-big' }, h('div', { class: `rank-badge ${rank}` }, rank), h('div', null, h('div', { class: 'kicker' }, t('rank')), h('div', { class: 'word' }, t(('rank' + rank) as Key), newBest ? h('span', { class: 'newrec' }, t('newRecord')) : null))),
        h('dl', { class: 'rows' },
          h('dt', null, t('tickets')), tkEl,
          h('dt', null, t('stampsL')), h('dd', null, h('span', { class: 'stamps' }, ...s.stamps.map(v => h('i', { class: v ? 'on' : '' })))),
          h('dt', null, t('misses')), h('dd', null, String(s.misses)),
          h('dt', null, t('time')), h('dd', null, fmtTime(s.time)),
          h('dt', null, t('best')), h('dd', null, `${r.bestRank || '—'} · ${r.bestTickets}/${tot.tickets}`)),
        newlyUnlocked ? h('div', { class: 'unlock' }, `🔓 ${t('unlocked')}：${stName(nextSt.from)} → ${stName(nextSt.to)}`) : null,
        h('div', { class: 'actions' },
          nextSt ? btn(t('next'), () => this.startStage(nextSt.id), 'primary autofocus', 'next', 'start') : null,
          btn(t('retry'), () => this.startStage(st.id), nextSt ? '' : 'primary autofocus', 'retry'),
          btn('', () => this.show('main'), 'ghost icon-btn', 'home', 'back'))));
    // 数字のカウントアップ
    let n = 0; const step = () => { n = Math.min(s.tickets, n + Math.max(1, Math.ceil(s.tickets / 30))); tkEl.textContent = `${n} / ${tot.tickets}`; if (n < s.tickets) { audio.play('ticket', Math.min(7, Math.floor(n / 8))); setTimeout(step, 28); } };
    setTimeout(step, 500);
    this.nav.onBack = () => this.show('main');
    return el;
  }

  // ----- 縦向きの案内 -----
  private rotateEl: HTMLElement | null = null;
  private checkRotate() {
    const portrait = innerHeight > innerWidth * 1.05;
    const touch = matchMedia('(pointer: coarse)').matches;
    const need = portrait && touch && !this.rotateDismissed && this.currentName !== 'splash';
    if (need && !this.rotateEl) {
      this.rotateEl = h('div', { class: 'rotate' }, h('div', { class: 'phone' }), h('p', null, t('rotate')),
        btn(t('playAnyway'), () => { this.rotateDismissed = true; this.rotateEl?.remove(); this.rotateEl = null; }, 'ghost'));
      document.getElementById('app')!.appendChild(this.rotateEl);
      if (this.currentName === 'game' && !this.game.paused) this.pause();
    } else if (!need && this.rotateEl) { this.rotateEl.remove(); this.rotateEl = null; }
  }
}
