/* Nayia Paradise Villa: shared behaviour for both design directions. */
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const V = window.VILLA || {};

  /* Mobile menu */
  const menuBtn = $('.menu');
  const menu = $('#menu');
  if (menuBtn && menu) {
    const set = (open) => {
      menuBtn.setAttribute('aria-expanded', String(open));
      document.body.classList.toggle('menu-open', open);
    };
    menuBtn.addEventListener('click', () => set(menuBtn.getAttribute('aria-expanded') !== 'true'));
    menu.addEventListener('click', (ev) => { if (ev.target.closest('a')) set(false); });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') set(false); });
  }

  /* Header becomes solid after the hero; current chapter is highlighted */
  const onScroll = () => document.body.classList.toggle('scrolled', scrollY > 60);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const links = new Map($$('#menu a[href^="#"]').map((a) => [a.getAttribute('href').slice(1), a]));
  if ('IntersectionObserver' in window) {
    const navWatch = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        links.forEach((a) => a.removeAttribute('aria-current'));
        links.get(en.target.id)?.setAttribute('aria-current', 'true');
      }
    }, { rootMargin: '-45% 0px -50% 0px' });
    $$('main section[id], #book').forEach((s) => navWatch.observe(s));
  }

  /* Reveal on scroll */
  const items = $$('.reveal');
  if (calm || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('in'));
  } else {
    document.documentElement.classList.add('anim');
    const revealWatch = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) { en.target.classList.add('in'); revealWatch.unobserve(en.target); }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach((el) => revealWatch.observe(el));
  }

  /* Gentle parallax on the hero photo */
  const par = $('[data-parallax] img');
  if (par && !calm) {
    let ticking = false;
    addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = Math.min(scrollY, innerHeight);
        par.style.transform = `translateY(${y * 0.18}px) scale(1.06)`;
        ticking = false;
      });
    }, { passive: true });
  }

  /* Horizontal photo rails (Greek Islands design) */
  $$('.rail-wrap').forEach((wrap) => {
    const rail = $('.rail', wrap);
    const go = (dir) => rail.scrollBy({ left: dir * rail.clientWidth * 0.8, behavior: calm ? 'auto' : 'smooth' });
    $('.prev', wrap)?.addEventListener('click', () => go(-1));
    $('.next', wrap)?.addEventListener('click', () => go(1));
    rail.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight') { ev.preventDefault(); go(1); }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(-1); }
    });
  });

  /* Photo viewer: opens the large version of any tour photo */
  const lb = $('.lb');
  if (lb) {
    const big = $('img', lb);
    const cap = $('figcaption', lb);
    let group = [];
    let idx = 0;
    let opener = null;
    const show = (i) => {
      idx = (i + group.length) % group.length;
      const im = $('img', group[idx]);
      big.src = im.currentSrc && im.currentSrc.includes('-1920') ? im.currentSrc : im.src.replace('-960.jpg', '-1920.jpg');
      big.alt = im.alt;
      cap.textContent = $('figcaption', group[idx].closest('figure'))?.textContent || '';
    };
    const close = () => { lb.hidden = true; document.body.classList.remove('lb-open'); opener?.focus(); };
    $$('.zoom').forEach((btn) => btn.addEventListener('click', () => {
      group = $$('.zoom', btn.closest('section'));
      opener = btn;
      lb.hidden = false;
      document.body.classList.add('lb-open');
      show(group.indexOf(btn));
      $('.lb-close', lb).focus();
    }));
    $('.lb-close', lb).addEventListener('click', close);
    $('.lb-prev', lb).addEventListener('click', () => show(idx - 1));
    $('.lb-next', lb).addEventListener('click', () => show(idx + 1));
    lb.addEventListener('click', (ev) => { if (ev.target === lb) close(); });
    document.addEventListener('keydown', (ev) => {
      if (lb.hidden) return;
      if (ev.key === 'Escape') close();
      if (ev.key === 'ArrowRight') show(idx + 1);
      if (ev.key === 'ArrowLeft') show(idx - 1);
    });
  }

  /* Booking enquiry form: validates, then prepares a WhatsApp message and an email */
  const form = $('#enquiry');
  const result = $('#enquiry-result');
  if (form && result) {
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    form.arrival.min = today;
    form.departure.min = today;
    form.arrival.addEventListener('change', () => { form.departure.min = form.arrival.value || today; });

    const nice = (iso) => {
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    };

    /* Monthly rates: the minimum stay follows the arrival month, each night is priced by its own month */
    const R = Array.isArray(V.rates) && V.rates.length === 12 ? V.rates : null;
    const euro = (n) => `€${n.toLocaleString('en-GB')}`;
    const utc = (x) => { const [y, m, d] = x.split('-').map(Number); return Date.UTC(y, m - 1, d); };
    const nightsOf = (a, d) => Math.round((utc(d) - utc(a)) / 864e5);
    const quote = (a, d) => {
      if (!R || !a || !d || d <= a) return null;
      const [y, m, day] = a.split('-').map(Number);
      const n = nightsOf(a, d);
      const per = new Map();
      let total = 0;
      for (let k = 0; k < n; k++) {
        const mi = new Date(y, m - 1, day + k).getMonth();
        total += R[mi][2];
        per.set(mi, (per.get(mi) || 0) + 1);
      }
      return { n, total, per, minMonth: R[m - 1][0], min: R[m - 1][1] };
    };
    const est = $('.estimate', form);
    const showQuote = () => {
      if (!est) return;
      const q = quote(form.arrival.value, form.departure.value);
      if (!q) {
        const a = form.arrival.value;
        if (R && a) {
          const r = R[Number(a.split('-')[1]) - 1];
          est.hidden = false;
          est.className = 'estimate';
          est.textContent = `Arriving in ${r[0]}: minimum stay ${r[1]} nights, ${euro(r[2])} a night.`;
        } else est.hidden = true;
        return;
      }
      const parts = [...q.per].map(([mi, k]) => `${k} × ${euro(R[mi][2])} in ${R[mi][0]}`).join(' + ');
      est.hidden = false;
      est.className = 'estimate' + (q.n < q.min ? ' short' : '');
      est.textContent = q.n < q.min
        ? `Stays arriving in ${q.minMonth} are at least ${q.min} nights. You've chosen ${q.n}.`
        : `${q.n} nights: estimated ${euro(q.total)} (${parts}). The owner confirms the final price.`;
    };
    ['change', 'input'].forEach((t) => { form.arrival.addEventListener(t, showQuote); form.departure.addEventListener(t, showQuote); });
    form.addEventListener('villa-dates', showQuote);

    const check = () => {
      const f = form;
      const errs = [];
      const bad = (el, msg) => { errs.push(msg); el.setAttribute('aria-invalid', 'true'); };
      $$('[aria-invalid]', f).forEach((el) => el.removeAttribute('aria-invalid'));
      if (f.name.value.trim().length < 2) bad(f.name, 'Please enter your name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.value.trim())) bad(f.email, 'Please enter a valid email address.');
      if (f.phone.value.trim() && !/^[+\d][\d\s()-]{6,}$/.test(f.phone.value.trim())) bad(f.phone, 'Please check the phone number, or leave it empty.');
      if (!f.arrival.value) bad(f.arrival, 'Please choose an arrival date.');
      else if (f.arrival.value < today) bad(f.arrival, 'The arrival date is in the past.');
      if (!f.departure.value) bad(f.departure, 'Please choose a departure date.');
      else if (f.arrival.value && f.departure.value <= f.arrival.value) bad(f.departure, 'Departure must be after arrival.');
      else if (window.villaAvail && !window.villaAvail.free(f.arrival.value, f.departure.value)) bad(f.arrival, 'Some of those nights are already booked. Please choose other dates on the calendar.');
      else {
        const q = quote(f.arrival.value, f.departure.value);
        if (q && q.n < q.min) bad(f.departure, `Stays arriving in ${q.minMonth} are at least ${q.min} nights. Please choose a later departure.`);
      }
      const adults = Number(f.adults.value);
      if (!Number.isInteger(adults) || adults < 1) bad(f.adults, 'Please enter at least one adult.');
      const kids = Number(f.children.value || 0);
      if (!Number.isInteger(kids) || kids < 0) bad(f.children, 'Please enter the number of children (0 or more).');
      else if (adults + kids > 10) bad(f.adults, 'The villa sleeps up to 10 guests. For a larger group, message us on WhatsApp first.');
      if (f.name.value.trim().length > 80 || f.email.value.trim().length > 120 || f.phone.value.trim().length > 30) bad(f.name, 'Please shorten your name, email or phone.');
      if (f.message.value.trim().length > 1500) bad(f.message, 'Please keep the message under 1,500 characters. You can add more when we reply.');
      return errs;
    };

    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const errs = check();
      const box = $('.errors', form);
      box.innerHTML = errs.map((m) => `<span>${m}</span>`).join('');
      if (errs.length) { $('[aria-invalid]', form)?.focus(); return; }

      const f = form;
      const nights = Math.round((new Date(f.departure.value) - new Date(f.arrival.value)) / 864e5);
      const lines = [
        `Booking request: ${V.name}`,
        '',
        `Name: ${f.name.value.trim()}`,
        `Email: ${f.email.value.trim()}`,
        f.phone.value.trim() ? `Phone: ${f.phone.value.trim()}` : null,
        `Arrival: ${nice(f.arrival.value)}`,
        `Departure: ${nice(f.departure.value)} (${nights} night${nights === 1 ? '' : 's'})`,
        `Guests: ${f.adults.value} adult${f.adults.value === '1' ? '' : 's'}${Number(f.children.value) ? `, ${f.children.value} child${f.children.value === '1' ? '' : 'ren'}` : ''}`,
        (() => { const q = quote(f.arrival.value, f.departure.value); return q ? `Estimated price: ${euro(q.total)} at the website rates (the owner confirms the final price)` : null; })(),
        f.message.value.trim() ? `\nMessage:\n${f.message.value.trim()}` : null,
      ].filter((l) => l !== null);
      const text = lines.join('\n');

      $('.summary', result).textContent = text;
      $('[data-send="wa"]', result).href = `${V.wa}?text=${encodeURIComponent(text)}`;
      $('[data-send="mail"]', result).href =
        `mailto:${V.email}?subject=${encodeURIComponent(`Booking request: ${f.arrival.value} to ${f.departure.value}`)}&body=${encodeURIComponent(text)}`;
      form.hidden = true;
      result.hidden = false;
      result.focus();

      emailGuide({
        to_name: f.name.value.trim(),
        to_email: f.email.value.trim(),
        phone: f.phone.value.trim() || 'not given',
        arrival: nice(f.arrival.value),
        departure: nice(f.departure.value),
        nights: String(nights),
        guests: lines.find((l) => l.startsWith('Guests: ')).slice(8),
        message: f.message.value.trim() || 'none',
        summary: text,
      });
    });

    /* Email the guest guide to the guest (and notify the owner) through EmailJS.
       Off until villa.json has EmailJS keys. Nothing is sent twice for the same enquiry. */
    const EJ = V.emailjs || {};
    let lastSent = '';
    const guideUrl = () => (EJ.siteUrl ? EJ.siteUrl.replace(/\/?$/, '/') : new URL('.', location.href).href) + 'guide.html';
    const send = (template, params) => fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service_id: EJ.serviceId, template_id: template, user_id: EJ.publicKey, template_params: params }),
    }).then(async (r) => { if (!r.ok) throw new Error(`${r.status} ${await r.text()}`); });
    const emailGuide = async (p) => {
      const status = $('.mail-status', result);
      if (!EJ.publicKey || !EJ.serviceId || !EJ.guestTemplateId) return;
      const key = `${p.to_email}|${p.arrival}|${p.departure}`;
      if (key === lastSent) return;
      const params = { ...p, villa_name: V.name, guide_url: guideUrl(), owner_email: V.email, owner_whatsapp: V.wa };
      status.hidden = false;
      status.className = 'mail-status';
      status.textContent = `Emailing the guest guide to ${p.to_email}…`;
      try {
        await send(EJ.guestTemplateId, params);
        lastSent = key;
        status.classList.add('ok');
        status.textContent = `We've emailed the guest guide to ${p.to_email}. If it hasn't arrived in a few minutes, check your spam folder.`;
        if (EJ.ownerTemplateId) send(EJ.ownerTemplateId, params).catch((err) => console.warn('Owner notification not sent:', err));
      } catch (err) {
        console.warn('Guest guide email not sent:', err);
        status.classList.add('fail');
        status.textContent = "We couldn't email the guest guide just now. You can open it with the link below.";
      }
    };

    $('[data-edit]', result).addEventListener('click', () => { result.hidden = true; form.hidden = false; form.name.focus(); });
    $('[data-copy]', result).addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      try {
        await navigator.clipboard.writeText($('.summary', result).textContent);
        btn.textContent = 'Copied';
      } catch {
        const r = document.createRange();
        r.selectNodeContents($('.summary', result));
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        btn.textContent = 'Text selected: press Copy';
      }
      setTimeout(() => { btn.textContent = 'Copy text'; }, 2500);
    });
  }
}
