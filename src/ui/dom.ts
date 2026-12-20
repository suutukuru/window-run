// 小さな DOM ヘルパーとメニュー操作（キーボード・ゲームパッドのフォーカス移動）
import { audio } from '../audio/audio';

type Attrs = Record<string, unknown> & { class?: string; style?: string };
type Child = Node | string | number | null | undefined | false | Child[];
export function h(tag: string, attrs: Attrs | null = null, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c: Child) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(add); return; }
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return el;
}
export const svg = (s: string) => { const d = document.createElement('div'); d.innerHTML = s.trim(); return d.firstElementChild as HTMLElement; };

export const ICONS = {
  back: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  play: '<svg class="ic" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  map: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="4" r="2" fill="currentColor"/><circle cx="19" cy="15" r="2" fill="currentColor"/></svg>',
  char: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  trophy: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8"/></svg>',
  gear: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>',
  help: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/></svg>',
  info: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1.5"/><rect x="14" y="4" width="5" height="16" rx="1.5"/></svg>',
  retry: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5"/></svg>',
  next: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  home: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>',
  lock: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};
export const icon = (k: keyof typeof ICONS) => svg(ICONS[k]);

export function btn(label: string | Node, onClick: () => void, cls = '', ic?: keyof typeof ICONS, sound = 'select') {
  return h('button', { class: 'btn ' + cls, onclick: (e: Event) => { e.stopPropagation(); audio.unlock(); audio.play(sound); onClick(); } }, ic ? icon(ic) : null, label);
}

/** 画面内のフォーカス可能要素を上下キー・ゲームパッドで移動 */
export class MenuNav {
  root: HTMLElement | null = null;
  onBack: (() => void) | null = null;
  private padPrev: Record<string, boolean> = {};
  private padRepeat = 0;
  constructor() {
    addEventListener('keydown', (e) => {
      if (!this.root) return;
      if (e.key === 'Escape' || e.key === 'Backspace') { if (this.onBack) { e.preventDefault(); audio.play('back'); this.onBack(); } return; }
      const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      const ae = document.activeElement as HTMLElement | null;
      if (dir && ae?.classList.contains('slider') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
      if (dir) { e.preventDefault(); this.move(dir); }
      if ((e.key === 'Enter' || e.key === ' ') && ae && this.root.contains(ae) && ae.tagName !== 'BUTTON') { e.preventDefault(); ae.click(); }
    });
  }
  items(): HTMLElement[] {
    if (!this.root) return [];
    const modal = this.root.querySelector('.modal') as HTMLElement | null;
    const scope = modal ?? this.root;
    return [...scope.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"], input.slider')].filter(e => e.offsetParent !== null);
  }
  move(d: number) {
    const its = this.items(); if (!its.length) return;
    const i = its.indexOf(document.activeElement as HTMLElement);
    const n = i < 0 ? 0 : (i + d + its.length) % its.length;
    its[n].focus({ preventScroll: false }); its[n].scrollIntoView?.({ block: 'nearest' });
    audio.play('move');
  }
  focusFirst(sel?: string) {
    const el = (sel && this.root?.querySelector<HTMLElement>(sel)) || this.items()[0];
    if (el && matchMedia('(hover: hover)').matches) el.focus({ preventScroll: true });
  }
  poll(dt: number) {
    if (!this.root) return;
    const pads = navigator.getGamepads?.() ?? [];
    const pad = [...pads].find(p => p);
    if (!pad) return;
    const st = { up: pad.buttons[12]?.pressed || pad.axes[1] < -0.6, down: pad.buttons[13]?.pressed || pad.axes[1] > 0.6,
      a: pad.buttons[0]?.pressed, b: pad.buttons[1]?.pressed, start: pad.buttons[9]?.pressed };
    this.padRepeat -= dt;
    for (const [k, v] of Object.entries(st)) {
      const was = this.padPrev[k];
      if (v && (!was || ((k === 'up' || k === 'down') && this.padRepeat <= 0))) {
        if (k === 'up') { this.move(-1); this.padRepeat = was ? 0.12 : 0.35; }
        if (k === 'down') { this.move(1); this.padRepeat = was ? 0.12 : 0.35; }
        if (k === 'a' && !was) (document.activeElement as HTMLElement)?.click();
        if (k === 'b' && !was && this.onBack) { audio.play('back'); this.onBack(); }
      }
      this.padPrev[k] = !!v;
    }
  }
}
