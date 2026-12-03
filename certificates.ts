/**
 * Certificate gallery for the portfolio.
 *
 * - Validates certificate data at runtime (type guards, no blind casts)
 * - Renders filterable cards with the DOM API (no innerHTML, so no injection risk)
 * - Opens an accessible full-screen viewer: keyboard, swipe, zoom, focus trap
 * - Opens / downloads the original files through Blob URLs, because browsers
 *   block top-level navigation to data: URLs
 *
 * Build: `npm run build` compiles this file and inlines the result into the HTML.
 */

interface Window {
  CertificateGallery?: {
    mount: (root: HTMLElement, data: unknown) => void;
  };
}

(() => {
  'use strict';

  type Kind = 'event' | 'internship';
  type FilterValue = 'all' | Kind;
  type StatusState = 'upcoming' | 'ongoing' | 'completed';

  interface CertFile {
    name: string;
    mime: string;
    /** base64 data: URI of the original document */
    data: string;
  }

  interface Certificate {
    id: string;
    kind: Kind;
    /** What the document is, e.g. "Certificate of Participation" */
    type: string;
    title: string;
    issuer: string;
    /** ISO date, YYYY-MM-DD */
    start: string;
    /** ISO date, only for multi-day events and internships */
    end?: string;
    summary: string;
    tags: string[];
    /** base64 data: URI used for the card thumbnail and the viewer */
    image: string;
    imageAlt: string;
    /** Original document when it differs from the image (e.g. a PDF) */
    file?: CertFile;
  }

  interface Status {
    state: StatusState;
    label: string;
    progress: number;
  }

  const FILTER_LABEL: Record<FilterValue, string> = {
    all: 'All',
    event: 'Events',
    internship: 'Internship',
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
  const MIME_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
  };
  const DAY_MS = 86_400_000;
  const FOCUSABLE = 'button:not([disabled]), a[href]:not([hidden]), [tabindex]:not([tabindex="-1"])';

  /* ------------------------------------------------------------------ */
  /* Validation                                                          */
  /* ------------------------------------------------------------------ */

  const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

  const isIsoDate = (v: unknown): v is string =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toUtc(v));

  function isCertFile(v: unknown): v is CertFile {
    if (typeof v !== 'object' || v === null) return false;
    const f = v as Record<string, unknown>;
    return isNonEmpty(f.name) && isNonEmpty(f.mime) && isNonEmpty(f.data) && f.data.startsWith('data:');
  }

  function isCertificate(v: unknown): v is Certificate {
    if (typeof v !== 'object' || v === null) return false;
    const c = v as Record<string, unknown>;
    return (
      isNonEmpty(c.id) &&
      (c.kind === 'event' || c.kind === 'internship') &&
      isNonEmpty(c.type) &&
      isNonEmpty(c.title) &&
      isNonEmpty(c.issuer) &&
      isIsoDate(c.start) &&
      (c.end === undefined || isIsoDate(c.end)) &&
      isNonEmpty(c.summary) &&
      Array.isArray(c.tags) &&
      c.tags.every((t) => typeof t === 'string') &&
      isNonEmpty(c.image) &&
      c.image.startsWith('data:image/') &&
      isNonEmpty(c.imageAlt) &&
      (c.file === undefined || isCertFile(c.file))
    );
  }

  /* ------------------------------------------------------------------ */
  /* Dates (UTC based, so the output never shifts with the visitor's TZ) */
  /* ------------------------------------------------------------------ */

  function toUtc(iso: string): number {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }

  function todayUtc(): number {
    const n = new Date();
    return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
  }

  function fmtDate(t: number): string {
    const d = new Date(t);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }

  function formatWhen(c: Certificate): string {
    const s = toUtc(c.start);
    const e = c.end ? toUtc(c.end) : s;
    if (e === s) return fmtDate(s);
    const a = new Date(s);
    const b = new Date(e);
    if (a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth()) {
      return `${a.getUTCDate()}\u2013${fmtDate(e)}`;
    }
    return `${fmtDate(s)} \u2013 ${fmtDate(e)}`;
  }

  function statusOf(c: Certificate, now: number = todayUtc()): Status {
    const s = toUtc(c.start);
    const e = toUtc(c.end ?? c.start);
    if (now < s) return { state: 'upcoming', label: `Starts ${fmtDate(s)}`, progress: 0 };
    if (now > e) return { state: 'completed', label: 'Completed', progress: 1 };
    const total = Math.round((e - s) / DAY_MS) + 1;
    const day = Math.round((now - s) / DAY_MS) + 1;
    return { state: 'ongoing', label: 'Ongoing', progress: Math.min(1, day / total) };
  }

  /* ------------------------------------------------------------------ */
  /* Files                                                               */
  /* ------------------------------------------------------------------ */

  const blobCache = new Map<string, string>();

  /** Turns a base64 data: URI into a cached blob: URL, or null if it is not decodable. */
  function blobUrl(key: string, dataUri: string): string | null {
    const cached = blobCache.get(key);
    if (cached) return cached;
    const comma = dataUri.indexOf(',');
    if (!dataUri.startsWith('data:') || comma < 0) return null;
    const meta = dataUri.slice(5, comma);
    if (!meta.endsWith(';base64')) return null;
    try {
      const bin = atob(dataUri.slice(comma + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: meta.slice(0, -';base64'.length) }));
      blobCache.set(key, url);
      return url;
    } catch {
      return null;
    }
  }

  window.addEventListener('pagehide', () => {
    blobCache.forEach((url) => URL.revokeObjectURL(url));
    blobCache.clear();
  });

  function originalOf(c: Certificate): CertFile {
    if (c.file) return c.file;
    const mime = c.image.slice(5, c.image.indexOf(';'));
    return { name: `${c.id}.${MIME_EXT[mime] ?? 'jpg'}`, mime, data: c.image };
  }

  /* ------------------------------------------------------------------ */
  /* DOM helper                                                          */
  /* ------------------------------------------------------------------ */

  type Attrs = Record<string, string | number | boolean | undefined>;
  type Child = Node | string | null | undefined;

  function h<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Attrs = {},
    ...kids: Child[]
  ): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === false) continue;
      if (key === 'class') el.className = String(value);
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    for (const kid of kids) if (kid !== null && kid !== undefined) el.append(kid);
    return el;
  }

  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

  /* ------------------------------------------------------------------ */
  /* Cards                                                               */
  /* ------------------------------------------------------------------ */

  function buildCard(c: Certificate, index: number): HTMLElement {
    const status = c.kind === 'internship' ? statusOf(c) : null;

    const when = h('div', { class: 'cert-when' }, h('span', {}, formatWhen(c)));
    if (status) {
      when.append(
        h('span', { class: 'cert-status', 'data-state': status.state }, h('i', { 'aria-hidden': 'true' }), status.label),
      );
    }

    const body = h(
      'div',
      { class: 'cert-body' },
      h('span', { class: 'cert-kind' }, c.type),
      h('h3', {}, c.title),
      h('p', { class: 'cert-issuer' }, c.issuer),
      when,
    );

    if (status && status.state === 'ongoing') {
      const fill = h('i', {});
      fill.style.width = `${Math.round(status.progress * 100)}%`;
      body.append(h('span', { class: 'cert-prog', 'aria-hidden': 'true' }, fill));
    }

    body.append(
      h('p', { class: 'cert-sum' }, c.summary),
      h('div', { class: 'chips' }, ...c.tags.map((t) => h('span', {}, t))),
      h(
        'button',
        { type: 'button', class: 'btn ghost cert-btn', 'data-open': index, 'aria-label': `View certificate: ${c.title}` },
        c.file ? 'View document' : 'View certificate',
      ),
    );

    const thumb = h(
      'button',
      { type: 'button', class: 'cert-thumb', 'data-open': index, 'aria-label': `Open ${c.title} in the viewer` },
      h('img', { src: c.image, alt: c.imageAlt, loading: 'lazy', decoding: 'async' }),
      h('span', { class: 'cert-zoom', 'aria-hidden': 'true' }, 'View'),
    );

    return h(
      'article',
      { class: 'cert', 'data-b': 'pop', 'data-l': `certs.${c.id}`, 'data-kind': c.kind },
      h('div', { class: 'cert-in' }, thumb, body),
    );
  }

  /* ------------------------------------------------------------------ */
  /* Viewer                                                              */
  /* ------------------------------------------------------------------ */

  function createViewer(items: Certificate[], getVisible: () => number[]) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const appRoot = document.getElementById('app');
    const html = document.documentElement;

    let current = -1;
    let zoomed = false;
    let lastFocus: HTMLElement | null = null;
    let closeTimer = 0;
    let startX = 0;
    let startY = 0;
    let swiping = false;
    let suppressClick = false;

    const kind = h('span', { class: 'cv-kind' });
    const title = h('h3', { id: 'cvTitle' });
    const meta = h('p', { class: 'cv-meta' });
    const closeBtn = h('button', { type: 'button', class: 'cv-x', 'data-close': true, 'aria-label': 'Close viewer' }, '\u00d7');
    const img = h('img', { class: 'cv-img', alt: '', draggable: 'false', decoding: 'async' });
    const stage = h('div', { class: 'cv-stage' }, img);

    const prev = h('button', { type: 'button', class: 'cv-btn', 'aria-label': 'Previous certificate' }, '\u2039 Prev');
    const next = h('button', { type: 'button', class: 'cv-btn', 'aria-label': 'Next certificate' }, 'Next \u203a');
    const pos = h('span', { class: 'cv-pos', 'aria-live': 'polite' });
    const zoomBtn = h('button', { type: 'button', class: 'cv-btn', 'aria-pressed': 'false', title: 'Zoom (Z)' }, 'Zoom');
    const openA = h('a', { class: 'cv-btn', target: '_blank', rel: 'noopener' }, 'Open');
    const dlA = h('a', { class: 'cv-btn' }, 'Download');

    const panel = h(
      'div',
      { class: 'cv-panel' },
      h('header', { class: 'cv-head' }, h('div', { class: 'cv-titles' }, kind, title, meta), closeBtn),
      stage,
      h(
        'footer',
        { class: 'cv-foot' },
        h('div', { class: 'cv-nav' }, prev, pos, next),
        h('div', { class: 'cv-actions' }, zoomBtn, openA, dlA),
      ),
    );

    const root = h(
      'div',
      { class: 'cv', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cvTitle', hidden: true },
      h('div', { class: 'cv-backdrop', 'data-close': true }),
      panel,
    );
    document.body.append(root);

    function setZoom(on: boolean, ox = 50, oy = 50): void {
      zoomed = on;
      root.classList.toggle('zoomed', on);
      zoomBtn.setAttribute('aria-pressed', String(on));
      stage.style.setProperty('--ox', `${ox}%`);
      stage.style.setProperty('--oy', `${oy}%`);
    }

    function pointerPercent(e: MouseEvent): [number, number] {
      const r = stage.getBoundingClientRect();
      return [clamp(((e.clientX - r.left) / r.width) * 100, 0, 100), clamp(((e.clientY - r.top) / r.height) * 100, 0, 100)];
    }

    function show(index: number): void {
      const c = items[index];
      if (!c) return;
      current = index;
      setZoom(false);

      kind.textContent = c.type;
      title.textContent = c.title;
      meta.textContent = `${c.issuer} \u00b7 ${formatWhen(c)}`;
      img.src = c.image;
      img.alt = c.imageAlt;

      const file = originalOf(c);
      const isPdf = file.mime === 'application/pdf';
      const url = blobUrl(c.id, file.data);
      openA.hidden = url === null;
      if (url) openA.href = url;
      openA.textContent = isPdf ? 'Open PDF' : 'Open full size';
      dlA.href = url ?? file.data;
      dlA.download = file.name;
      dlA.textContent = isPdf ? 'Download PDF' : 'Download';

      const visible = getVisible();
      const at = visible.indexOf(index);
      pos.textContent = at >= 0 ? `${at + 1} / ${visible.length}` : '';
      prev.disabled = next.disabled = visible.length < 2;
    }

    function step(dir: 1 | -1): void {
      const visible = getVisible();
      if (visible.length < 2) return;
      const at = visible.indexOf(current);
      const target = at < 0 ? visible[0] : visible[(at + dir + visible.length) % visible.length];
      show(target);
    }

    function lockScroll(): void {
      const gutter = window.innerWidth - html.clientWidth;
      html.style.overflow = 'hidden';
      if (gutter > 0) html.style.paddingRight = `${gutter}px`;
    }

    function unlockScroll(): void {
      html.style.overflow = '';
      html.style.paddingRight = '';
    }

    function trapFocus(e: KeyboardEvent): void {
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    /* Registered in the capture phase so the page's own shortcuts (R, L, T, Space) stay quiet while open. */
    function onKeyDown(e: KeyboardEvent): void {
      e.stopPropagation();
      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          close();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          step(-1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          step(1);
          break;
        case 'z':
        case 'Z':
          e.preventDefault();
          setZoom(!zoomed);
          break;
        case 'Tab':
          trapFocus(e);
          break;
        case ' ':
          if (!(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) e.preventDefault();
          break;
        case 'ArrowUp':
        case 'ArrowDown':
        case 'PageUp':
        case 'PageDown':
        case 'Home':
        case 'End':
          e.preventDefault();
          break;
        default:
          break;
      }
    }

    function open(index: number, opener: HTMLElement | null): void {
      window.clearTimeout(closeTimer);
      lastFocus = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      show(index);
      lockScroll();
      root.hidden = false;
      requestAnimationFrame(() => root.classList.add('open'));
      closeBtn.focus({ preventScroll: true });
      appRoot?.setAttribute('inert', '');
      document.addEventListener('keydown', onKeyDown, true);
    }

    function close(): void {
      if (root.hidden) return;
      document.removeEventListener('keydown', onKeyDown, true);
      root.classList.remove('open');
      appRoot?.removeAttribute('inert');
      lastFocus?.focus({ preventScroll: true });
      const finish = (): void => {
        root.hidden = true;
        setZoom(false);
        unlockScroll();
      };
      if (reduced) finish();
      else closeTimer = window.setTimeout(finish, 220);
    }

    root.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('[data-close]')) close();
    });
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));
    zoomBtn.addEventListener('click', () => setZoom(!zoomed));

    img.addEventListener('click', (e) => {
      if (suppressClick) return;
      const [x, y] = pointerPercent(e);
      setZoom(!zoomed, x, y);
    });
    stage.addEventListener('pointerdown', (e) => {
      startX = e.clientX;
      startY = e.clientY;
      swiping = !zoomed;
    });
    stage.addEventListener('pointermove', (e) => {
      if (!zoomed || (e.pointerType !== 'mouse' && e.buttons === 0)) return;
      const [x, y] = pointerPercent(e);
      stage.style.setProperty('--ox', `${x}%`);
      stage.style.setProperty('--oy', `${y}%`);
    });
    stage.addEventListener('pointerup', (e) => {
      if (!swiping) return;
      swiping = false;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        suppressClick = true;
        window.setTimeout(() => {
          suppressClick = false;
        }, 60);
        step(dx < 0 ? 1 : -1);
      }
    });

    return { open };
  }

  /* ------------------------------------------------------------------ */
  /* Mount                                                               */
  /* ------------------------------------------------------------------ */

  function mount(root: HTMLElement, data: unknown): void {
    const grid = root.querySelector<HTMLElement>('#certGrid');
    const bar = root.querySelector<HTMLElement>('#certFilters');
    const count = root.querySelector<HTMLElement>('#certCount');
    if (!grid || !bar) return;

    const raw: unknown[] = Array.isArray(data) ? data : [];
    const items = raw.filter(isCertificate);
    if (items.length !== raw.length) {
      console.warn(`[certificates] ${raw.length - items.length} entr${raw.length - items.length === 1 ? 'y was' : 'ies were'} skipped: invalid shape.`);
    }
    if (items.length === 0) {
      grid.append(h('p', { class: 'cert-empty' }, 'Certificates will appear here soon.'));
      return;
    }

    const cards = items.map(buildCard);
    grid.append(...cards);

    let visible = items.map((_, i) => i);
    const viewer = createViewer(items, () => visible);

    const kinds = Array.from(new Set(items.map((c) => c.kind)));
    const filters: FilterValue[] = kinds.length > 1 ? ['all', ...kinds] : [];
    const buttons = filters.map((f, i) =>
      h('button', { type: 'button', class: 'cbtn', 'data-f': f, 'aria-pressed': i === 0 }, FILTER_LABEL[f]),
    );
    bar.append(...buttons);

    function applyFilter(f: FilterValue): void {
      visible = items.map((_, i) => i).filter((i) => f === 'all' || items[i].kind === f);
      cards.forEach((card, i) => {
        const on = visible.includes(i);
        card.classList.toggle('dim', !on);
        card.toggleAttribute('inert', !on);
      });
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === f)));
      if (count) count.textContent = `Showing ${visible.length} of ${items.length}`;
    }

    bar.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.cbtn') : null;
      if (btn) applyFilter(btn.dataset.f as FilterValue);
    });

    grid.addEventListener('click', (e) => {
      const trigger = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-open]') : null;
      if (!trigger) return;
      const index = Number(trigger.dataset.open);
      if (Number.isInteger(index) && items[index]) viewer.open(index, trigger);
    });

    applyFilter('all');
  }

  window.CertificateGallery = { mount };
})();
