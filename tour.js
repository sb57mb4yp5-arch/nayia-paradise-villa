/* Scroll tour: reveals, slow-drifting photo bands, sideways rails, and the tour map. */
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const on = document.documentElement.classList.contains('tour-on');
  const stops = $$('.t-stop');
  const links = $$('#t-stops a');
  const now = $('.t-map-now');
  const bar = $('.t-map-bar i');
  const toggle = $('.t-map-toggle');

  const setMap = (open) => { toggle.setAttribute('aria-expanded', String(open)); document.body.classList.toggle('map-open', open); };
  toggle.addEventListener('click', () => setMap(toggle.getAttribute('aria-expanded') !== 'true'));
  $('#t-stops').addEventListener('click', (ev) => { if (ev.target.closest('a')) setMap(false); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') setMap(false); });

  // Text and photos rise in as they come into view
  const reveal = $$('.rise, .words, .t-pic').filter((el) => !el.closest('.t-band'));
  if (!on || !('IntersectionObserver' in window)) reveal.forEach((el) => el.classList.add('in'));
  else {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    }), { rootMargin: '0px 0px -12% 0px', threshold: 0.05 });
    reveal.forEach((el) => io.observe(el));
  }

  const par = on ? $$('[data-par]') : [];
  const rails = on ? $$('.t-rail').map((r) => ({ r, t: $('.t-track', r) })) : [];
  // Walk-through: the previous area's last view grows and dissolves into the next area
  const walks = on ? $$('.t-band').map((b) => ({ b, stage: $('.t-band-stage', b), from: $('.from img', b), to: $('.to img', b), line: $('.t-walk-line', b) })) : [];
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const smooth = (a, z, x) => { const t = clamp((x - a) / (z - a)); return t * t * (3 - 2 * t); };
  const walk = (vh) => walks.forEach((w) => {
    const r = w.b.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh) return;
    const span = r.height - vh;
    const m = clamp(-r.top / (span * 0.8));
    const ease = 1 - Math.pow(1 - m, 2);
    w.from.style.transform = `scale(${(1 + m * 1.1).toFixed(3)})`;
    w.from.parentElement.style.opacity = (1 - smooth(0.25, 0.8, m)).toFixed(3);
    w.to.style.transform = `scale(${(1.3 - 0.28 * ease).toFixed(3)})`;
    w.stage.style.setProperty('--v', (Math.sin(Math.PI * m)).toFixed(3));
    if (w.line) w.line.style.opacity = (smooth(0.12, 0.35, m) * (1 - smooth(0.6, 0.82, m))).toFixed(3);
    w.b.classList.toggle('arrived', m > 0.82);
  });

  let current = -2;
  const update = () => {
    const vh = innerHeight;
    walk(vh);
    // Photo bands move slower than the page
    par.forEach((el) => {
      const box = el.parentElement.getBoundingClientRect();
      if (box.bottom < 0 || box.top > vh) return;
      const mid = box.top + box.height / 2 - vh / 2;
      el.style.transform = `translate3d(0, ${(-mid * +el.dataset.par).toFixed(1)}px, 0)`;
    });
    // Rails slide sideways while they pass through the screen
    rails.forEach(({ r, t }) => {
      const box = r.getBoundingClientRect();
      if (box.bottom < 0 || box.top > vh) return;
      const p = Math.min(1, Math.max(0, (vh - box.top) / (vh + box.height)));
      const max = Math.max(0, t.scrollWidth - r.clientWidth);
      t.style.transform = `translate3d(${(-p * max).toFixed(1)}px, 0, 0)`;
    });
    // Tour map
    let active = -1;
    stops.forEach((s, i) => { const b = s.getBoundingClientRect(); if (b.top <= vh * 0.5 && b.bottom > vh * 0.5) active = i; });
    document.body.classList.toggle('on-tour', active >= 0);
    document.body.classList.toggle('scrolled', scrollY > 60);
    if (active >= 0 && active !== current) {
      current = active;
      links.forEach((a) => a.removeAttribute('aria-current'));
      links[active].setAttribute('aria-current', 'step');
      now.innerHTML = links[active].innerHTML;
    }
    if (stops.length) {
      const first = stops[0].offsetTop;
      const last = stops[stops.length - 1];
      const end = last.offsetTop + last.offsetHeight - vh;
      bar.style.transform = `scaleX(${Math.min(1, Math.max(0, (scrollY - first) / Math.max(1, end - first)))})`;
    }
  };
  let ticking = false;
  addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { update(); ticking = false; });
  }, { passive: true });
  addEventListener('resize', update);
  update();
}
