/**
 * Scroll-spy for the top navigation.
 * Marks the link of the section currently under the reading line with aria-current,
 * so sighted users get a highlight and screen readers get the current location.
 */

interface Window {
  NavSpy?: {
    init: () => void;
  };
}

(() => {
  'use strict';

  interface Entry {
    link: HTMLAnchorElement;
    section: HTMLElement;
  }

  function init(): void {
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nav .links a[href^="#"]'));
    const entries: Entry[] = [];
    for (const link of links) {
      const section = document.getElementById(link.hash.slice(1));
      if (section) entries.push({ link, section });
    }
    if (entries.length === 0) return;

    let queued = false;

    const update = (): void => {
      queued = false;
      const line = window.innerHeight * 0.4;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let active: HTMLAnchorElement | null = null;

      for (const { link, section } of entries) {
        const r = section.getBoundingClientRect();
        if (r.top <= line && r.bottom > line) active = link;
      }
      if (atBottom) active = entries[entries.length - 1].link;

      for (const { link } of entries) {
        if (link === active) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
    };

    const schedule = (): void => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    };

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
  }

  window.NavSpy = { init };
})();
