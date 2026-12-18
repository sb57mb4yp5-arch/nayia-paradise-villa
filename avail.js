/* Availability calendar for the booking request form.
   Reads availability.json (booked nights, written by the calendar sync on GitHub),
   greys out booked nights and lets guests pick arrival and departure with two taps.
   It never confirms a booking: the owner does. If the data can't be loaded or is out of date,
   it says so and the form still works. */
{
  const box = document.querySelector('.avail');
  const form = document.querySelector('#enquiry');
  if (box && form) {
    const $ = (s) => box.querySelector(s);
    const status = $('.avail-status');
    const months = $('.avail-months');
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
    const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
    const today = iso(new Date());

    let booked = new Set();      // nights that are taken (the night starting on that date)
    let trusted = false;         // true when fresh data was loaded
    let start = new Date(); start.setDate(1);
    const visible = () => (matchMedia('(max-width: 620px)').matches ? 1 : 2);

    const free = (a, d) => {
      if (!a || !d || d <= a) return true;
      for (let x = a; x < d; x = addDays(x, 1)) if (booked.has(x)) return false;
      return true;
    };
    // site.js asks this before preparing a request
    window.villaAvail = { free: (a, d) => !trusted || free(a, d), get trusted() { return trusted; } };

    const render = () => {
      const a = form.arrival.value;
      const d = form.departure.value;
      let html = '';
      for (let k = 0; k < visible(); k++) {
        const m = new Date(start.getFullYear(), start.getMonth() + k, 1);
        const title = m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
        let cells = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((w) => `<span class="dow" aria-hidden="true">${w}</span>`).join('');
        const lead = (m.getDay() + 6) % 7;
        cells += '<span></span>'.repeat(lead);
        const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
        for (let day = 1; day <= days; day++) {
          const s = iso(new Date(m.getFullYear(), m.getMonth(), day));
          const past = s < today;
          const taken = booked.has(s);
          // a booked night can still be a departure day (the morning the next guests arrive)
          const departOk = a && !d && s > a && free(a, s);
          const cls = ['day'];
          if (past) cls.push('past');
          if (taken) cls.push('booked');
          if (a && s === a) cls.push('pick', 'start');
          if (d && s === d) cls.push('pick', 'end');
          if (a && d && s > a && s < d) cls.push('pick');
          const disabled = past || (taken && !departOk);
          const label = parse(s).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + (taken ? ', booked' : '');
          cells += `<button type="button" class="${cls.join(' ')}" data-d="${s}" ${disabled ? 'disabled' : ''} aria-label="${label}">${day}</button>`;
        }
        html += `<div class="avail-month"><p class="avail-title">${title}</p><div class="avail-grid">${cells}</div></div>`;
      }
      months.innerHTML = html;
      $('[data-step="-1"]').disabled = start <= new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    };

    months.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-d]');
      if (!b) return;
      const s = b.dataset.d;
      const a = form.arrival.value;
      if (a && !form.departure.value && s > a && free(a, s)) form.departure.value = s;
      else if (!booked.has(s)) { form.arrival.value = s; form.departure.value = ''; }
      form.arrival.dispatchEvent(new Event('change', { bubbles: true }));
      form.dispatchEvent(new Event('villa-dates'));
      render();
    });
    box.addEventListener('click', (ev) => {
      const nav = ev.target.closest('.avail-nav');
      if (!nav || nav.disabled) return;
      start = new Date(start.getFullYear(), start.getMonth() + Number(nav.dataset.step), 1);
      render();
    });
    ['arrival', 'departure'].forEach((n) => form[n].addEventListener('change', () => {
      if (n === 'arrival' && form.arrival.value) {
        const m = parse(form.arrival.value);
        const first = new Date(start), last = new Date(start.getFullYear(), start.getMonth() + visible(), 1);
        if (m < first || m >= last) start = new Date(m.getFullYear(), m.getMonth(), 1);
      }
      render();
    }));
    addEventListener('resize', render);

    const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const load = async () => {
      const tries = [box.dataset.url, 'availability.json'].filter(Boolean);
      for (const u of tries) {
        try {
          const r = await fetch(`${u}${u.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / 6e4)}`, { cache: 'no-store' });
          if (!r.ok) continue;
          const j = await r.json();
          if (!j || !j.updated || !Array.isArray(j.booked)) continue;
          return j;
        } catch (e) { /* try the next address */ }
      }
      return null;
    };
    render();
    load().then((j) => {
      if (!j) {
        status.textContent = "We couldn't load the latest availability. Send your request and the owner will confirm the dates.";
        box.classList.add('unknown');
        return;
      }
      booked = new Set();
      // only well-formed date pairs, and never more than about 3 years ahead, so a damaged file can't freeze the page
      const ok = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(parse(s)) === s;
      const last = addDays(today, 3 * 366);
      j.booked.forEach((pair) => {
        if (!Array.isArray(pair) || !ok(pair[0]) || !ok(pair[1])) return;
        const d = pair[1] < last ? pair[1] : last;
        for (let x = pair[0] < addDays(today, -3) ? addDays(today, -3) : pair[0]; x < d; x = addDays(x, 1)) booked.add(x);
      });
      const ageHours = (Date.now() - new Date(j.updated).getTime()) / 36e5;
      trusted = ageHours <= Number(box.dataset.stale || 30);
      status.textContent = trusted
        ? `Updated ${when(j.updated)}. The owner confirms every booking.`
        : `Last updated ${when(j.updated)}, so some dates may have changed. The owner will confirm.`;
      box.classList.toggle('unknown', !trusted);
      render();
    });
  }
}
