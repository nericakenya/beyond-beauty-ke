/**
 * Beyond Beauty — sideways rails with page dots that follow the swipe.
 *
 *   BBCarousel.init(track, dotsWrap, { dotClass })
 *
 * The rail snaps card by card (CSS scroll-snap), so one swipe moves one card and the dots move by
 * one. There is one dot per place the rail can rest (each card's left edge, then the very end), so the
 * last dot lights when the rail hits the end. Tapping a dot goes there. Rebuilds when the screen
 * size changes how many cards fit.
 */
(function (root) {
  function init(track, dotsWrap, opts) {
    if (!track || !dotsWrap) return;
    opts = opts || {};
    const dotClass = opts.dotClass || 'hs-carousel__dot';
    let starts = [];   // scrollLeft target of each page

    const items = () => Array.from(track.children);
    const gapOf = () => parseFloat(getComputedStyle(track).columnGap) || 0;
    const leftOf = (el) => el.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft;

    function measure() {
      const list = items();
      // Chromium keeps stale snap points when a rail was laid out while hidden: nudge it to recompute
      track.style.scrollSnapType = 'none'; void track.offsetWidth; track.style.scrollSnapType = '';
      const max = Math.max(0, track.scrollWidth - track.clientWidth);
      // One dot per place the rail can rest: each card's left edge, and the very end
      starts = list.map((el) => Math.min(Math.round(leftOf(el)), max));
      starts = starts.filter((s, i) => i === 0 || s > starts[i - 1] + 2);
    }

    function paint() {
      dotsWrap.innerHTML = starts.length > 1
        ? starts.map((_, i) => `<button class="${dotClass}${i === 0 ? ' is-active' : ''}" type="button" aria-label="Show card ${i + 1} of ${starts.length}"></button>`).join('')
        : '';
      sync();
    }

    function current() {
      const x = track.scrollLeft, max = track.scrollWidth - track.clientWidth;
      if (max > 0 && x >= max - 2) return starts.length - 1;
      let best = 0;
      starts.forEach((s, i) => { if (Math.abs(s - x) < Math.abs(starts[best] - x)) best = i; });
      return best;
    }

    function sync() {
      const page = current();
      if (prev) { prev.disabled = page === 0; next.disabled = page === starts.length - 1; }
      dotsWrap.querySelectorAll('.' + dotClass).forEach((el, i) => {
        el.classList.toggle('is-active', i === page);
        if (i === page) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
      });
    }

    // Web: arrow buttons beside the rail (hidden by CSS below 1024px)
    let prev, next;
    if (opts.arrows) {
      const host = document.createElement('div'); host.className = 'bb bb-rail-arrows'; track.parentElement.appendChild(host);
      const mk = (dir) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'bb-square-btn bb-rail-arrow bb-rail-arrow--' + dir; b.setAttribute('aria-label', dir === 'prev' ? 'Previous cards' : 'Next cards'); b.innerHTML = '<svg class="bb-icon" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><polyline points="' + (dir === 'prev' ? '15 6 9 12 15 18' : '9 6 15 12 9 18') + '"/></svg>'; host.appendChild(b); return b; };
      prev = mk('prev'); next = mk('next');
      const step = (d) => { const x = track.scrollLeft; const target = d > 0 ? starts.find((s) => s > x + 4) : [...starts].reverse().find((s) => s < x - 4); track.scrollTo({ left: target != null ? target : (d > 0 ? track.scrollWidth : 0), behavior: 'smooth' }); };
      prev.addEventListener('click', () => step(-1)); next.addEventListener('click', () => step(1));
    }
    let raf = null;
    track.addEventListener('scroll', () => { if (raf) return; raf = requestAnimationFrame(() => { raf = null; sync(); }); }, { passive: true });
    dotsWrap.addEventListener('click', (e) => {
      const b = e.target.closest('.' + dotClass);
      if (!b) return;
      const i = Array.from(dotsWrap.querySelectorAll('.' + dotClass)).indexOf(b);
      if (starts[i] != null) track.scrollTo({ left: starts[i], behavior: 'smooth' });
    });

    let timer = null;
    const rebuild = () => { if (!track.clientWidth) return; measure(); paint(); };
    // Covers resizes and a hidden section being shown (its width goes from 0 to something)
    if (window.ResizeObserver) new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(rebuild, 100); }).observe(track);
    else window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(rebuild, 150); });
    // Images and fonts settle the layout after first paint: measure again once they have
    requestAnimationFrame(rebuild);
    window.addEventListener('load', rebuild, { once: true });
    track._bbCarouselRebuild = rebuild;
    rebuild();
  }
  root.BBCarousel = { init };
})(window);
