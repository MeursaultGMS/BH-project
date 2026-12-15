/* 
   SAMPAGUITA BOARDINGHOUSE PORTAL  -  api.js     
   (the [BACKEND] layer)

     [A1] api()       one function that talks to the server
     [A2] load()      downloads the data this person may see  -> db, SESS
     [A3] act()       run an action, reload data, redraw, show the toast
     [A4] buttons     replaces the data-changing actions in app.js [S12]
     [A5] forms       replaces the submit branches in app.js [S13.4]
     [A6] meters      replaces the meter "change" branch in app.js [S13.3]
     [A7] boot        starts the app
     
     */
(() => {
  'use strict';

  /* [A1] ONE FUNCTION FOR EVERY SERVER CALL */
  async function api(method, path, data) {
    let res;
    try {
      res = await fetch('/api' + path, {
        method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify(data || {})
      });
    } catch (e) { throw new Error('Cannot reach the server. Check your connection.') }
    let out = {};
    try { out = await res.json() } catch (e) {}
    if (!res.ok) { const err = new Error(out.error || 'Something went wrong. Please try again.'); err.status = res.status; throw err }
    return out;
  }

  /* [A2] LOAD DATA. The server only sends what this person is allowed to see. */
  const emptyDb = () => ({
    seq: 0, rc: 0, gone: { rooms: {}, tenants: {} }, users: [], tenants: [], rooms: [], reservations: [], rentals: [],
    payments: [], expenses: [], maint: [], notes: [], emails: [], inspections: [], readings: [], meterRate: 0, waterRate: 0
  });
  async function load() {
    const d = await api('GET', '/bootstrap');
    SESS = { staff: d.me.staff, tenant: d.me.tenant };      // who is signed in (from the server cookie)
    db = Object.assign(emptyDb(), d);
  }
  const refresh = () => load().then(render).catch(() => {});

  /* [A3] RUN AN ACTION: call server -> reload -> redraw -> toast. Returns the reply, or null if it failed. */
  async function act(fn, opts = {}) {
    try {
      const r = await fn();
      await load(); render();
      if (r && r.message) toast(r.message);
      return r || {};
    } catch (e) {
      toast(e.message || 'Something went wrong.');
      if ((e.status === 401 && (SESS.staff || SESS.tenant)) || opts.refresh) { try { await load(); render() } catch (_) {} }
      return null;
    }
  }
  const id = v => Number(v);                                   // "12" -> 12 (NaN becomes a harmless 404)
  const doLookup = async (email, phone) => {                   // public "My reservation" search
    const r = await api('POST', '/reservations/lookup', { email, phone });
    lookup = { email: email.trim().toLowerCase(), phone: digits(phone), rows: r.rows };
    return r;
  };

  /* [A4] BUTTON ACTIONS that change data (same names as app.js [S12]) */
  Object.assign(A, {
    async reset() { toast('Demo reset is not available with the server database.') },
    tout() { lookup = null; return act(async () => { await api('POST', '/auth/logout', { portal: 'tenant' }); location.hash = 'portal'; return {} }) },
    sout() { return act(async () => { await api('POST', '/auth/logout', { portal: 'staff' }); location.hash = 'portal'; return {} }) },
    rtoggle: v => act(() => api('POST', `/rooms/${id(v)}/toggle`)),
    delroomok(v) { A.close(); return act(() => api('DELETE', `/rooms/${id(v)}`)) },
    contact: v => act(() => api('POST', `/reservations/${id(v)}/contact`)),
    cancelres: v => act(() => api('POST', `/reservations/${id(v)}/cancel`)),
    endrent: v => act(() => api('POST', `/rentals/${id(v)}/end`)),
    deltenantok(v) { A.close(); return act(() => api('DELETE', `/tenants/${id(v)}`)) },
    delmgr: v => act(() => api('DELETE', `/managers/${id(v)}`)),
    advance: v => act(() => api('POST', `/maintenance/${id(v)}/advance`)),
    insp(v) { const [op, i] = v.split(':'); return act(() => api('POST', `/inspections/${id(i)}/${encodeURIComponent(op)}`)) },
    payok: v => act(() => api('POST', `/payments/${id(v)}/receive`)),
    sendbill(v) { const [r, m] = v.split(':'); return act(() => api('POST', '/bills/send', { rental: id(r), month: m })) },
    billpay(v) { const [r, m] = v.split(':'); return act(() => api('POST', '/bills/pay', { rental: id(r), month: m })) },
    readall() {
      const h = location.hash.slice(1), staff = h.startsWith('ow-') || h.startsWith('mg-');
      return act(() => api('POST', '/notifications/read-all', { portal: staff ? 'staff' : 'tenant' }));
    }
  });

  // "My reservation" page: reads the search result that came from the server (not the whole reservations table)
  VC.status = function () {
    const rs = (lookup && lookup.rows) || [];
    return pg('My reservation', 'Enter the Gmail and phone number you used when reserving.') +
      `<form id="f-look" class="panel wide">${field(['email', 'Gmail', 'email'])}${field(['phone', 'Phone number', 'tel'])}<div class="row"><button class="btn">Check status</button></div></form>` +
      (lookup ? '<h2>Your reservations</h2>' + tbl(['Room', 'Reserved on', 'Move-in', 'Status', 'What happens next'],
        rs.map(s => [esc(rn(s.room)), s.rdate, s.move, b(s.status), MSG[s.status]]), 'No reservation found for that Gmail and phone number.') : '');
  };

  /* [A5] FORMS: one entry per form id (same ids as app.js [S13.4]). d = the typed values. */
  const F = {
    'f-slogin': d => api('POST', '/auth/login', { portal: 'staff', username: d.username, password: d.password }),
    'f-tlogin': d => api('POST', '/auth/login', { portal: 'tenant', username: d.username, password: d.password }),
    'f-res': async d => { const r = await api('POST', '/reservations', d); done = { name: d.name.trim(), phone: d.phone.trim() }; await doLookup(d.email, d.phone); pick = ''; return r },
    'f-look': d => doLookup(d.email, d.phone),
    'f-room': d => api('POST', '/rooms', d),
    'f-editroom': d => api('PUT', `/rooms/${id(d.id)}`, d),
    'f-confirm': d => api('POST', `/reservations/${id(d.res)}/confirm`, d),
    'f-pw': d => api('POST', `/users/${id(d.user)}/password`, { password: d.password }),
    'f-pay': d => api('POST', '/payments', d),
    'f-exp': d => api('POST', '/expenses', d),
    'f-mgr': d => api('POST', '/managers', d),
    'f-maint': d => api('POST', '/maintenance/request', d),
    'f-rate': d => api('POST', '/settings/rates', d),
    'f-log': d => api('POST', '/maintenance/log', d),
    'f-insp': d => api('POST', '/inspections', d)
  };
  // capture phase = runs BEFORE the old submit listener in app.js, which we then stop
  document.addEventListener('submit', async e => {
    const f = e.target, run = F[f.id];
    if (!run) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const d = Object.fromEntries(new FormData(f));
    const ok = await act(() => run(d));
    if (ok && $('#dlg').open) $('#dlg').close();                // popup closes only when the server accepted it
  }, true);

  /* [A6] METER FIELDS (electricity kWh / water m³). Shows the typed value instantly, saves in the background. */
  document.addEventListener('change', e => {
    const el = e.target;
    if (!(el.classList && el.classList.contains('meter'))) return;
    e.stopImmediatePropagation();
    const r = db.rentals.find(y => y.id == el.dataset.rental), m = el.dataset.month, f = el.dataset.f;
    let x = db.readings.find(y => y.rental === r.id && y.month === m);
    if (x && x.status === 'Paid') { toast('Already paid. Cannot edit.'); render(); return }
    if (!x) { const b0 = readOf(r, m); x = { id: 0, rental: r.id, month: m, prev: b0.prev, curr: '', wprev: b0.wprev, wcurr: '', rate: db.meterRate, wrate: db.waterRate, status: 'Unpaid' }; db.readings.push(x) }
    x[f] = el.value === '' ? (f === 'curr' || f === 'wcurr' ? '' : 0) : +el.value;
    if (!billCalc(r, x).ok) toast('A current reading is lower than the previous one');
    render();
    api('PUT', '/readings', { rental: r.id, month: m, field: f, value: el.value })
      .then(res => { x.id = res.reading.id })
      .catch(async err => { toast(err.message); try { await load(); render() } catch (_) {} });   // server said no -> show the real data again
  }, true);

  /* [A7] BOOT: ask the server who is signed in + load data, then draw the page */
  window.addEventListener('hashchange', refresh);               // fresh data on every page change
  document.addEventListener('visibilitychange', () => {         // and when you come back to the tab
    const busy = $('#dlg').open || /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '');
    if (document.visibilityState === 'visible' && (SESS.staff || SESS.tenant) && !busy) refresh();
  });
  (async () => {
    db = emptyDb(); SESS = { staff: null, tenant: null };
    try { await load() } catch (e) { toast(e.message) }
    render();
  })();
})();
