/*
   SAMPAGUITA BOARDINGHOUSE PORTAL  -  app.js
   Every block has a label like [S6.2]. 
   Press Ctrl+F and search the label.
   Search "[BACKEND]" 
   to see every place a server call would replace code.
   
   FLOW OF EVERY CLICK:
     button has data-act="name:value"  ->  [S13] click listener
       -> A.name(value)  in [S12]  ->  changes db  ->  save()  ->  render()
   FLOW OF EVERY FORM:
     <form id="f-xxx"> -> [S13] submit listener -> branch "f.id==='f-xxx'"
       -> changes db -> save() -> render() -> toast()

   SECTIONS
     [S1]  Config, constants, room photos
     [S2]  Small helpers (format, date, hash, toast, storage)
     [S3]  Seed (demo) data = the "database" shape
     [S4]  Session (who is logged in) + lookups
     [S5]  UI builders (badge, button, table, form field, dialog)
     [S6]  Business logic (due dates, payments, notifications, income)
     [S7]  PUBLIC portal pages  (Reservation Portal)
     [S8]  TENANT portal pages
     [S9]  OWNER + MANAGER portal pages (shared views + role menus)
     [S10] Page shells (home, about, portal chooser, login, dashboard)
     [S11] Router: render()
     [S12] Actions (button clicks)
     [S13] Event wiring (click, submit, change, input)
     [S14] Boot (start the app)

   PORTAL CONNECTION MAP (who can open what)
     Reservation Portal (public)  #rooms #reserve #status
     Tenant Portal (login)        #tenant #my-payments #my-bills #my-maintenance #my-notices
     Owner Portal  (role owner)   #ow-*  overview, rooms, reservations, tenants,
                                  payments & dues, inspections, expenses,
                                  maintenance, notifications, accounts
     Manager Portal(role manager) #mg-*  rooms, reservations, payments & dues,
                                  inspections, maintenance, notifications
   Data links between portals:
     Public reserve form  -> db.reservations -> Owner/Manager "Reservations"
     Confirm payment      -> creates user+tenant+rental+payment
     Payments & dues page -> db.payments (+ due dates from rentals.dueDay)
     Electricity & water (same page) -> db.readings -> Tenant "My bills" + notice + email
     Manager payment      -> db.payments + notification to OWNER
     Inspection           -> db.inspections + notification + email to TENANT
   ===================================================================== */

   //basaha ug tarung palihug ko
   
/* ===== [S1] CONFIG ================================================== */
const
 KEY   = 'bh-portal-v2',               // [S1.1] localStorage key (v2 = new data shape)
 HOUSE = 'Sampaguita Boardinghouse';   // [S1.2] name shown on receipts and title
const TYPES = ['Single', 'Studio', 'Bedspace'];   // [S1.3] allowed room types
// [S1.4] room type -> photo file (put the 3 images next to index.html)
const ROOM_IMG = { Single: 'single.png', Studio: 'studiotype.png', Bedspace: 'bedspacer.png' };
// [S1.5] short description shown on each room card
const TYPE_LABEL = {
  Single:   'Single room - private, 1 bed',
  Studio:   'Studio room - private, with own space',
  Bedspace: 'Bedspace - shared room, 1 bed'
};

/* ===== [S2] SMALL HELPERS =========================================== */
// [S2.1] app state. db = all data. SESS = logged in users. ov = owner overview filters.
let db, SESS = { tenant: null, staff: null }, lookup = null, pick = '', done = null;
let ov = { inc: 'month', rep: 'month', pf: 'All', pm: '', pt: '', mm: '' };   // income filter, report filter, Payments page: due-date pill, history month, history tenant

const $ = s => document.querySelector(s);                                   // [S2.2] shortcut for querySelector
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); // [S2.3] stops HTML injection
const peso = n => '₱' + Number(n).toLocaleString('en-PH');                  // [S2.4] 2500 -> ₱2,500
// [S2.5] today's date as YYYY-MM-DD in the user's local time
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) };
const digits = s => String(s).replace(/\D/g, '');                           // [S2.6] keep only numbers (phone matching)
const nid = () => ++db.seq;                                                 // [S2.7] next unique id  [BACKEND] the database creates ids
// [S2.8] save everything. [BACKEND] replace with: await fetch('/api/...') calls per change
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch (e) {} };
// [S2.9] small popup message at the bottom
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2800) };
// [S2.10] password hash (demo only). [BACKEND] hash with bcrypt/argon2 on the SERVER, never in the browser
async function sha(s) {
  if (!(window.crypto && crypto.subtle)) { let h = 5381; for (const c of s) h = (h * 33 + c.charCodeAt(0)) >>> 0; return 'x' + h }
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
}
const rcpt = n => 'R-' + String(n).padStart(4, '0');                       // [S2.11] receipt number format R-0007

/* ===== [S3] SEED DATA (demo database) =============================== */
// [S3.1] builds the starting data. [BACKEND] these become database tables (see BACKEND_GUIDE.md)
async function seed() {
  const o = await sha('owner123'), m = await sha('manager123'), t = await sha('tenant123');
  return {
    seq: 100, rc: 6,                               // seq = id counter, rc = receipt counter
    gone: { rooms: {}, tenants: {} },              // names of deleted rooms/tenants so old receipts still show a name
    users: [                                        // login accounts (role decides which portal opens)
      { id: 1, username: 'owner',   password: o, role: 'owner' },
      { id: 2, username: 'manager', password: m, role: 'manager' },
      { id: 3, username: 'maria',   password: t, role: 'tenant' },
      { id: 4, username: 'jun',     password: t, role: 'tenant' }],
    tenants: [                                      // tenant profile, linked to users by "user"
      { id: 1, user: 3, name: 'Maria Santos',  phone: '0917 000 0001', email: 'maria.santos@gmail.com',  address: 'Purok 3, Sample Barangay', date: '2026-06-01' },
      { id: 2, user: 4, name: 'Jun Dela Cruz', phone: '0917 000 0002', email: 'jun.delacruz@gmail.com', address: 'Purok 7, Sample Barangay', date: '2026-08-15' }],
    rooms: [                                        // [id, number, type, monthly rate, status]
      [1, '101', 'Single', 2500, 'Occupied'], [2, '102', 'Single', 2500, 'Occupied'],
      [3, '103', 'Studio', 4000, 'Available'], [4, '104', 'Studio', 4000, 'Reserved'],
      [5, '105', 'Bedspace', 1500, 'Available'], [6, '201', 'Studio', 4000, 'Maintenance'],
      [7, '106', 'Single', 2500, 'Available']
    ].map(([id, number, type, rate, status]) => ({ id, number, type, rate, status })),
    reservations: [{ id: 1, name: 'Ana Lim', phone: '0917 000 0003', email: 'ana.lim@gmail.com', address: 'Purok 5, Sample Barangay', room: 4, rdate: '2026-12-01', move: '2026-12-15', status: 'Pending' }],
    // rental = tenant + room. dueDay = day of the month rent is due.
    rentals: [
      { id: 1, tenant: 1, room: 1, start: '2026-06-01', end: '', rent: 2500, dueDay: 5,  status: 'Active' },
      { id: 2, tenant: 2, room: 2, start: '2026-08-15', end: '', rent: 2500, dueDay: 15, status: 'Active' }],
    // payment: kind = 'Rent due' | 'Advance' | 'Utility', period = month it pays for, by = who collected it
    payments: [[1, 1, '2026-09-05', 'Cash (face to face)', 'Paid'], [2, 1, '2026-10-04', 'Cash (face to face)', 'Paid'], [3, 1, '2026-11-05', 'Cash (face to face)', 'Paid'],
               [4, 2, '2026-09-06', 'Cash (face to face)', 'Paid'], [5, 2, '2026-10-06', 'Cash (face to face)', 'Paid'], [6, 2, '2026-11-10', 'GCash', 'Pending']]
      .map(([id, rental, date, method, status]) => ({ id, rental, amount: 2500, date, method, status, receipt: rcpt(id), kind: 'Rent due', period: date.slice(0, 7), note: '', by: 'owner' })),
    expenses: [{ id: 1, user: 1, desc: 'Electricity bill', amount: 3200, date: '2026-11-12' }, { id: 2, user: 1, desc: 'Water bill', amount: 900, date: '2026-11-14' }, { id: 3, user: 1, desc: 'Electricity bill', amount: 3000, date: '2026-10-12' }],
    maint: [   // caretaker log. loc = free text place, rental = tenant room (optional), priority = Normal | Urgent
      { id: 1, rental: 2, desc: 'Ceiling fan stopped working', date: '2026-11-20', status: 'Open', priority: 'Normal' },
      { id: 2, loc: 'Ground Pantry', desc: 'Refill 5-gallon drinking water containers (4x)', date: '2026-12-05', status: 'Done', priority: 'Normal' },
      { id: 3, loc: 'Room 203 (Vacant)', desc: 'Repaint window sill and test digital sub-meter display', date: '2026-12-07', status: 'Open', priority: 'Urgent' }],
    // NEW tables --------------------------------------------------------
    notes: [{ id: 90, to: 'owner', title: 'Welcome', text: 'New reservations and payments collected by the manager appear here.', date: today(), read: false }], // to = 'owner' | 'manager' | tenant id
    emails: [],        // demo outbox: emails "sent" to tenants/clients  [BACKEND] real emails
    inspections: [],   // scheduled room inspections
    meterRate: 13,     // electricity rate per kWh (editable on Payments & dues)
    waterRate: 30,     // water rate per cubic meter (m³)
    // each tenant's own meters per month: prev/curr = electricity kWh, wprev/wcurr = water m³. status Unpaid | Paid
    readings: [
      { id: 92, rental: 1, month: curMonth(), prev: 1208, curr: 1518, wprev: 40, wcurr: 46, rate: 13, wrate: 30, status: 'Unpaid' },
      { id: 93, rental: 2, month: curMonth(), prev: 2110, curr: 2235, wprev: 55, wcurr: 60, rate: 13, wrate: 30, status: 'Unpaid' }]

  };
}

/* ===== [S4] SESSION + LOOKUPS ======================================= */
// [S4.1] read/write who is logged in (kept per browser tab). [BACKEND] use a secure cookie / JWT instead
const sget = k => { try { const id = sessionStorage.getItem('bh-' + k); return id ? db.users.find(u => u.id === +id) || null : null } catch (e) { return null } };
const sset = (k, u) => { SESS[k] = u; try { u ? sessionStorage.setItem('bh-' + k, u.id) : sessionStorage.removeItem('bh-' + k) } catch (e) {} };

// [S4.2] id -> readable name. Falls back to db.gone so deleted rooms/tenants still show on old records
const tn = id => (db.tenants.find(t => t.id === id) || { name: db.gone.tenants[id] || 'Unknown' }).name;
const rn = id => (db.rooms.find(r => r.id === id) || { number: db.gone.rooms[id] || '?' }).number;
const myT = () => SESS.tenant && db.tenants.find(t => t.user === SESS.tenant.id);                              // [S4.3] logged in tenant profile
const myRent = () => { const t = myT(); return t && db.rentals.find(r => r.tenant === t.id && r.status === 'Active') }; // [S4.4] their active rental
const myRentIds = () => { const t = myT(); return db.rentals.filter(r => t && r.tenant === t.id).map(r => r.id) };    // [S4.5] all their rental ids

/* ===== [S5] UI BUILDERS ============================================= */
// [S5.1] colored status badge. Class = "s-" + status without spaces (see style.css [C9])
const b = s => `<span class="badge s-${s.toLowerCase().replace(/\s/g, '')}">${s}</span>`;
// [S5.2] button that triggers A[a] in [S12]. a="name:value"
const bt = (a, l, c = 'ghost') => `<button class="btn sm ${c}" data-act="${a}">${l}</button>`;
const stat = (n, l) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`;                                    // [S5.3] number box
const pg = (t, s, x) => `<div class="top"><div><h1>${t}</h1><p class="sub">${s}</p></div>${x || ''}</div>`;      // [S5.4] page title area
// [S5.5] table builder: headers, rows (array of arrays of HTML), text if no rows
const tbl = (h, rows, empty) => rows.length ? `<div class="scroll"><table><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>` : `<p class="empty">${empty}</p>`;
// [S5.6] form field: [name,label,type,options,value,optional]. select: value = selected option
const field = ([n, l, t, o, v, opt]) =>
  t === 'hidden' ? `<input type="hidden" name="${n}" value="${esc(v)}">` :
  t === 'select' ? `<label>${l}<select name="${n}">${o.map(x => { const val = Array.isArray(x) ? x[0] : x, txt = Array.isArray(x) ? x[1] : x; return `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(txt)}</option>` }).join('')}</select></label>` :
  `<label>${l}<input name="${n}" type="${t || 'text'}" ${t === 'number' ? 'min="0" step="any" ' : ''}${opt ? '' : 'required'} value="${esc(v == null ? '' : v)}"></label>`;
// [S5.7] opens the popup form. id = form id used in [S13]. extra = HTML placed above the buttons
const dlg = (id, title, fs, ok, extra = '') => { $('#dlg').innerHTML = `<form id="${id}"><h2>${title}</h2>${fs.map(x => field(x)).join('')}${extra}<div class="row"><button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn">${ok}</button></div></form>`; $('#dlg').showModal() };
// [S5.8] "Are you sure?" popup. okAct = action that runs if they press Yes
const askDlg = (title, text, okAct) => { $('#dlg').innerHTML = `<h2>${title}</h2><p>${text}</p><div class="row"><button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn danger" data-act="${okAct}">Yes, continue</button></div>`; $('#dlg').showModal() };
// [S5.9] dropdown that changes owner filters (handled by the "change" listener in [S13])
const picker = (key, label) => `<label class="sel">${label}<select data-set="${key}">${[['month', 'Monthly'], ['year', 'Yearly'], ['all', 'Overall']].map(([v, t]) => `<option value="${v}"${ov[key] === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;

/* ===== [S6] BUSINESS LOGIC ========================================== */
// [S6.1] month helpers. Months are text "YYYY-MM"
const curMonth = () => today().slice(0, 7);
const addMonths = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const dim = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();          // days in month
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);                // days from a to b
// [S6.2] due date of a rental for month m (uses dueDay, shortened for short months)
const dueDate = (r, m) => m + '-' + String(Math.min(r.dueDay || +r.start.slice(8, 10), dim(m))).padStart(2, '0');
const per = p => p.period || p.date.slice(0, 7);                                              // [S6.3] month a payment pays for
// [S6.4] PAYMENT SCHEDULE of one rental: next unpaid month, due date, status, advance months
const sched = r => {
  const paid = new Set(db.payments.filter(p => p.rental === r.id && p.status === 'Paid' && p.kind !== 'Utility').map(per));
  let m = curMonth() < r.start.slice(0, 7) ? r.start.slice(0, 7) : curMonth();
  for (let i = 0; i < 60 && paid.has(m); i++) m = addMonths(m, 1);        // skip months already paid (advance payments)
  const due = dueDate(r, m), diff = dayDiff(today(), due);
  const status = (paid.has(curMonth()) && m > curMonth()) ? 'Advance paid' : diff < 0 ? 'Overdue' : diff <= 5 ? 'Due soon' : 'Upcoming';
  return { month: m, due, diff, status, adv: [...paid].filter(x => x > curMonth()).length };
};
const dueText = s => s.status === 'Advance paid' ? 'Paid ahead' : s.diff < 0 ? (-s.diff) + ' day(s) overdue' : s.diff === 0 ? 'Due today' : 'in ' + s.diff + ' day(s)';
// [S6.5] notifications. to = 'owner' | 'manager' | tenant id.  [BACKEND] POST /notifications (+ push/email)
const notify = (to, title, text) => db.notes.push({ id: nid(), to, title, text, date: today(), read: false });
const unread = to => db.notes.filter(n => n.to === to && !n.read).length;
// [S6.6] demo email. Saved to the outbox only.  [BACKEND] send a real Gmail/SMTP email here
const sendMail = (to, subject, body) => db.emails.push({ id: nid(), to, subject, body, date: today() });
// [S6.7] record a payment + receipt. If a MANAGER collects it, the OWNER gets a notification
const pay = (rental, amount, method, o = {}) => {
  db.rc = (db.rc || 0) + 1;
  const by = SESS.staff ? SESS.staff.username : 'system', role = SESS.staff ? SESS.staff.role : '';
  const p = { id: nid(), rental, amount, date: today(), method, status: 'Paid', receipt: rcpt(db.rc), kind: o.kind || 'Rent due', period: o.period === undefined ? curMonth() : o.period, note: o.note || '', by };
  db.payments.push(p);
  if (role === 'manager') { const r = db.rentals.find(x => x.id === rental) || {}; notify('owner', 'Payment collected by manager', `${by} collected ${peso(amount)} from ${tn(r.tenant)} (Room ${rn(r.room)}), receipt ${p.receipt}.`) }
  return p;
};
// [S6.8] income/expense total of entries whose date starts with prefix ('2026-12' month, '2026' year, '' overall)
const sumIn = (arr, pre) => arr.filter(x => x.date.startsWith(pre)).reduce((s, x) => s + x.amount, 0);
const activeRentals = () => db.rentals.filter(r => r.status === 'Active');
const free = () => db.rooms.filter(r => r.status === 'Available');
const hasActive = tid => db.rentals.some(r => r.tenant === tid && r.status === 'Active');

// [S6.8b] METER BILLING helpers (each tenant has own electricity kWh + water m³ meter)
// last saved "curr" value before month m (field f = 'curr' or 'wcurr'): becomes the next month's "prev"
const lastCurr = (r, m, f) => { const p = db.readings.filter(x => x.rental === r.id && x.month < m && x[f] !== '' && x[f] != null).sort((a, b) => b.month.localeCompare(a.month))[0]; return p ? p[f] : 0 };
// reading of one rental + month. If none saved yet, returns a blank one (saved only when you type)
const readOf = (r, m) => db.readings.find(x => x.rental === r.id && x.month === m) || { prev: lastCurr(r, m, 'curr'), curr: '', wprev: lastCurr(r, m, 'wcurr'), wcurr: '', status: 'Unpaid' };
// usage x rate for electricity and water. total due = rent + electricity + water. ok=false if a current reading is lower than previous
const billCalc = (r, x) => {
  const eu = x.curr === '' ? 0 : x.curr - x.prev, wu = x.wcurr === '' ? 0 : x.wcurr - x.wprev, ok = eu >= 0 && wu >= 0, has = x.curr !== '' || x.wcurr !== '';
  const elec = ok ? eu * (x.rate || db.meterRate) : 0, water = ok ? wu * (x.wrate || db.waterRate) : 0;
  return { eu, wu, ok, has, elec, water, total: r.rent + elec + water };
};

// [S6.9] one payment row for tables. staff=true adds Tenant/Room/Collected-by columns
const payRows = (arr, staff) => arr.map(p => {
  const r = db.rentals.find(x => x.id === p.rental) || {};
  return (staff ? [esc(tn(r.tenant)), esc(rn(r.room))] : [])
    .concat([p.date, p.kind === 'Utility' ? '-' : per(p), b(p.kind || 'Rent due') + (p.note ? `<small>${esc(p.note)}</small>` : ''), peso(p.amount), esc(p.method)])
    .concat(staff ? [esc(p.by || '')] : [])
    .concat([b(p.status) + (staff && p.status === 'Pending' ? '<div class="acts">' + bt('payok:' + p.id, 'Mark received', '') + '</div>' : ''), bt('receipt:' + p.id, p.receipt)]);
});
const PAYH = ['Date', 'For month', 'Type / note', 'Amount', 'Method'];                         // [S6.10] payment table headers

// [S6.11] room card (public). Shows the photo for the room type
const roomCard = r => `<div class="card"><img class="room-img" src="${ROOM_IMG[r.type] || ROOM_IMG.Single}" alt="${esc(r.type)} room" loading="lazy"><b>Room ${esc(r.number)}</b><span>${esc(TYPE_LABEL[r.type] || r.type)}</span><span class="rate">${peso(r.rate)} per month</span><div class="row l">${bt('pick:' + r.id, 'Reserve this room', '')}</div></div>`;
const MSG = { Pending: 'Waiting for the owner to contact you.', Contacted: 'The owner has contacted you. Visit for the room viewing, then pay the owner face to face.', Confirmed: 'Payment confirmed. Sign in on the Tenant portal with the login the owner gave you.', Cancelled: 'This reservation was cancelled.' };

/* ===== [S7] PUBLIC PORTAL (Reservation Portal) ====================== */
const VC = {
  // [S7.1] #rooms  list of available rooms with photos
  rooms() { const f = free(); return pg('Available rooms', 'Choose a room to reserve.') + (f.length ? `<div class="cards">${f.map(roomCard).join('')}</div>` : '<p class="empty">No rooms are available right now. Please check again later.</p>') },
  // [S7.2] #reserve  reservation form -> submit handled in [S13] "f-res"
  reserve() {
    if (done) return `<div class="panel"><h1>Reservation sent</h1><p>Thank you, ${esc(done.name)}. The owner will contact you at ${esc(done.phone)} to arrange a room viewing.</p><p>If you like the room, you pay the owner face to face. After the payment is confirmed, the owner creates your tenant account.</p><div class="row"><a class="btn ghost" href="#status">Check my reservation</a></div></div>`;
    const f = free(); if (!f.length) return pg('Reserve a room', '') + '<p class="empty">No rooms are available right now. Please check again later.</p>';
    return pg('Reserve a room', 'Only these details are needed.') + `<form id="f-res" class="panel wide">${[['name', 'Full name'], ['phone', 'Phone number', 'tel'], ['address', 'Address'], ['email', 'Gmail', 'email']].map(x => field(x)).join('')}<label>Room<select name="room">${f.map(r => `<option value="${r.id}" ${String(r.id) === String(pick) ? 'selected' : ''}>Room ${esc(r.number)}, ${r.type}, ${peso(r.rate)}</option>`).join('')}</select></label>${field(['move', 'Preferred move-in date', 'date', null, today()])}<div class="row"><button class="btn">Send reservation</button></div></form>`
  },
  // [S7.4] #status  look up reservations using Gmail + phone
  status() {
    const rs = lookup ? db.reservations.filter(s => s.email.toLowerCase() === lookup.email && digits(s.phone) === lookup.phone) : [];
    return pg('My reservation', 'Enter the Gmail and phone number you used when reserving.') + `<form id="f-look" class="panel wide">${field(['email', 'Gmail', 'email'])}${field(['phone', 'Phone number', 'tel'])}<div class="row"><button class="btn">Check status</button></div></form>` +
      (lookup ? '<h2>Your reservations</h2>' + tbl(['Room', 'Reserved on', 'Move-in', 'Status', 'What happens next'], rs.map(s => [esc(rn(s.room)), s.rdate, s.move, b(s.status), MSG[s.status]]), 'No reservation found for that Gmail and phone number.') : '')
  }
};

/* ===== [S8] TENANT PORTAL =========================================== */
const VT = {
  // [S8.1] #tenant  my room, rent, NEXT DUE DATE and details
  tenant() {
    const t = myT(), r = myRent(), rm = r && db.rooms.find(x => x.id === r.room), s = r && sched(r);
    return pg('My room', 'Welcome, ' + esc(t ? t.name : '') + '.') + (r ? `<img class="room-hero" src="${ROOM_IMG[rm.type] || ROOM_IMG.Single}" alt="My room"><div class="stats">${stat('Room ' + esc(rm.number), rm.type)}${stat(peso(r.rent), 'monthly rent')}${stat(s.due, 'next due date (' + b(s.status) + ')')}${stat(s.adv, 'month(s) paid in advance')}</div><p class="sub">${dueText(s)} for ${s.month}. Rent is due every month on day ${+dueDate(r, s.month).slice(8)}.</p><h2>My details</h2>` + tbl(['Phone', 'Gmail', 'Address'], [[esc(t.phone), esc(t.email), esc(t.address)]], '') : '<p class="empty">You have no active rental right now.</p>')
  },
  // [S8.2] #my-payments  payment history + receipts
  'my-payments'() { return pg('Payment history', 'Tap a receipt number to view your online receipt.') + tbl(PAYH.concat(['Status', 'Receipt']), payRows([...db.payments].reverse().filter(p => myRentIds().includes(p.rental)), false), 'No payments yet.') },
  // [S8.3] #my-bills  rent + electricity + water for each month, with a billing slip
  'my-bills'() { return pg('My bills', 'Rent, electricity (kWh) and water (m³) for each month.') + tbl(['Month', 'Rent', 'Electricity', 'Water', 'Total due', 'Status', 'Slip'], [...db.readings].reverse().filter(x => myRentIds().includes(x.rental)).map(x => { const r = db.rentals.find(y => y.id === x.rental), c = billCalc(r, x); return c.has && c.ok ? [x.month, peso(r.rent), peso(c.elec) + `<small>${c.eu} kWh</small>`, peso(c.water) + `<small>${c.wu} m³</small>`, `<b>${peso(c.total)}</b>`, b(x.status), bt('slip:' + r.id + ':' + x.month, 'Slip')] : null }).filter(Boolean), 'No bills yet.') },
  // [S8.4] #my-maintenance  send/see repair requests (form "f-maint")
  'my-maintenance'() { const r = myRent(); return pg('Maintenance', 'Report a problem in your room.', r ? bt('newmaint', 'New request', '') : '') + tbl(['Date', 'Problem', 'Status'], [...db.maint].reverse().filter(m => myRentIds().includes(m.rental)).map(m => [m.date, esc(m.desc), b(m.status)]), r ? 'No requests yet.' : 'You need an active rental to send requests.') },
  // [S8.5] #my-notices  NEW: inspection schedules, bills and other notices
  'my-notices'() { const t = myT(); return pg('Notices', 'Inspection schedules and bills sent to you.', bt('readall', 'Mark all as read')) + tbl(['Date', 'Notice', ''], db.notes.filter(n => t && n.to === t.id).reverse().map(n => [n.date, `<b>${esc(n.title)}</b><small>${esc(n.text)}</small>`, n.read ? '' : b('New')]), 'No notices yet.') }
};

/* ===== [S9] OWNER + MANAGER PORTAL ================================== */
/* [S9.A] SHARED VIEWS: written once, used by both owner (ow-) and manager (mg-) menus */

// [S9.1] ROOMS: manager/owner can edit number, type, rate. Delete only if room is Available
const roomsView = () => pg('Rooms', 'Edit room name, type and rate. A room can only be deleted while it is Available.', bt('newroom', 'Add room', '')) +
  tbl(['Photo', 'Room', 'Type', 'Monthly rate', 'Status', ''], db.rooms.map(r => [
    `<img class="thumb" src="${ROOM_IMG[r.type] || ROOM_IMG.Single}" alt="">`, `<b>${esc(r.number)}</b>`, r.type, peso(r.rate), b(r.status),
    bt('editroom:' + r.id, 'Edit') +
    (r.status === 'Available' || r.status === 'Maintenance' ? ' ' + bt('rtoggle:' + r.id, r.status === 'Maintenance' ? 'Mark available' : 'Mark under repair') : '') +
    (r.status === 'Available' ? ' ' + bt('delroom:' + r.id, 'Delete') : ` <button class="btn sm ghost" disabled title="Only an Available room can be deleted">Delete</button>`)
  ]), 'No rooms yet.');

// [S9.2] MAINTENANCE & CARETAKER LOG: list with priority badge, Mark done / Reopen, "+ Log request"
const maintView = () => pg('Maintenance & caretaker log', 'Track repairs and ground-floor deliveries.', bt('newlog', '+ Log request', '')) +
  (db.maint.length ? `<div class="log">${[...db.maint].reverse().map(m => { const r = db.rentals.find(x => x.id === m.rental), loc = m.loc || (r ? 'Room ' + rn(r.room) + ' - ' + tn(r.tenant) : 'General'), dn = m.status === 'Done';
    return `<div class="log-item"><div><b class="${dn ? 'strike' : ''}">${esc(loc)}</b> ${b(dn ? 'Completed' : (m.priority || 'Normal'))}<p>${esc(m.desc)}</p><small>Logged: ${m.date}</small></div>${dn ? bt('advance:' + m.id, 'Reopen') : bt('advance:' + m.id, 'Mark done', '')}</div>` }).join('')}</div>` : '<p class="empty">No requests.</p>');

// [S9.3] RESERVATIONS (manager now has access): contact > confirm payment (creates tenant account)
const resView = () => pg('Reservations', 'Contact the client, show the room, take payment face to face, then create the tenant account.') + tbl(['Client', 'Room', 'Move-in', 'Status', ''], [...db.reservations].reverse().map(s => [`<b>${esc(s.name)}</b><small>${esc(s.phone)}, ${esc(s.email)}</small><small>${esc(s.address)}</small>`, esc(rn(s.room)), s.move, b(s.status), s.status === 'Pending' ? bt('contact:' + s.id, 'Mark contacted', '') + ' ' + bt('cancelres:' + s.id, 'Cancel') : s.status === 'Contacted' ? bt('confpay:' + s.id, 'Confirm payment', '') + ' ' + bt('cancelres:' + s.id, 'Cancel') : '']), 'No reservations yet.');

// [S9.5] INSPECTIONS: schedule -> notice in Tenant portal + email to tenant Gmail
const inspView = () => pg('Schedule inspection', 'Each schedule is posted in the tenant portal and emailed to the tenant Gmail.', bt('newinsp', 'Schedule inspection', '')) +
  tbl(['Tenant', 'Room', 'Date', 'Time', 'Purpose', 'Status', ''], [...db.inspections].reverse().map(i => { const r = db.rentals.find(x => x.id === i.rental) || {}; return [esc(tn(r.tenant)), esc(rn(r.room)), i.date, i.time, esc(i.purpose) + (i.note ? `<small>${esc(i.note)}</small>` : ''), b(i.status), i.status === 'Scheduled' ? bt('insp:done:' + i.id, 'Mark done', '') + ' ' + bt('insp:cancel:' + i.id, 'Cancel') : ''] }), 'No inspections scheduled.') +
  '<h2>Emails sent to tenants (demo outbox)</h2>' + tbl(['Date', 'To', 'Subject'], [...db.emails].reverse().slice(0, 8).map(m => [m.date, esc(m.to), esc(m.subject)]), 'No emails yet.');

// [S9.5b] ELECTRICITY & WATER per tenant: type previous/current electricity kWh and water m³. Bill = usage x rate. Used inside the Payments & dues page
const meterView = () => {
  const m = ov.mm || curMonth();
  const rows = activeRentals().map(r => {
    const x = readOf(r, m), c = billCalc(r, x), paid = x.status === 'Paid', ro = paid ? ' disabled' : '', key = `data-rental="${r.id}" data-month="${m}"`;
    const inp = (f, v) => `<input class="meter" type="number" min="0" step="any" ${key} data-f="${f}" value="${v}"${ro}>`;       // saved by the change listener [S13.3]
    const cell = (u, amt, unit) => !c.has ? '-' : c.ok ? `<b>${peso(amt)}</b><small>${u} ${unit}</small>` : '<small>Check reading</small>';
    return [`<b>${esc(tn(r.tenant))}</b><small>Room ${esc(rn(r.room))}</small>`, peso(r.rent), inp('prev', x.prev), inp('curr', x.curr), cell(c.eu, c.elec, 'kWh'), inp('wprev', x.wprev), inp('wcurr', x.wcurr), cell(c.wu, c.water, 'm³'),
      `<b class="due">${c.ok ? peso(c.total) : '-'}</b>`, b(x.status),
      `<div class="acts">${c.has && c.ok ? bt('slip:' + r.id + ':' + m, 'Slip') : ''}${c.has && c.ok && !paid ? bt('sendbill:' + r.id + ':' + m, 'Send bill') + bt('billpay:' + r.id + ':' + m, 'Mark paid', '') : ''}</div>`];
  });
  return '<h2>Electricity & water per tenant</h2><p class="sub">Type each tenant’s previous and current meter reading. Total due = rent + electricity + water. Send bill notifies the tenant; Mark paid records the receipts.</p>' +
    `<div class="toolbar"><label class="sel">Month<input type="month" data-set="mm" value="${m}"></label>${bt('setrate', 'Rates: ' + peso(db.meterRate) + '/kWh, ' + peso(db.waterRate) + '/m³', '')}</div>` +
    tbl(['Tenant & room', 'Rent', 'Elec. prev', 'Elec. curr', 'Electric bill', 'Water prev', 'Water curr', 'Water bill', 'Total due', 'Status', 'Bill'], rows, 'No active tenants.');
};

// [S9.6] PAYMENTS & DUE DATES (one page): (1) summary (2) tenant due dates + Record payment (3) electricity & water per tenant (4) payment history
//        Manager collections notify the owner ([S6.7]). Pending payments get a "Mark received" button.
const PF = ['All', 'Overdue', 'Due soon', 'Upcoming', 'Advance paid'];
const payView = () => {
  const mk = curMonth(), paidAll = db.payments.filter(p => p.status === 'Paid');
  const order = { Overdue: 0, 'Due soon': 1, Upcoming: 2, 'Advance paid': 3 };                       // most urgent first
  const all = activeRentals().map(r => ({ r, s: sched(r) })).sort((a, b) => order[a.s.status] - order[b.s.status] || a.s.diff - b.s.diff);
  const cnt = k => all.filter(x => x.s.status === k).length, f = ov.pf || 'All';
  const dueRows = all.filter(x => f === 'All' || x.s.status === f).map(({ r, s }) => [
    `<b>${esc(tn(r.tenant))}</b><small>Room ${esc(rn(r.room))}</small>`, peso(r.rent), 'Day ' + +dueDate(r, s.month).slice(8),
    `${s.due}<small>${dueText(s)} (for ${s.month})</small>`, b(s.status), s.adv ? s.adv + ' month(s)' : '-', bt('newpay:' + r.id, 'Record payment', '')]);
  const pm = ov.pm || '', pt = ov.pt || '', tenants = [...new Set(db.rentals.map(r => r.tenant))];
  const hist = [...db.payments].reverse().filter(p => (!pm || p.date.startsWith(pm)) && (!pt || (db.rentals.find(r => r.id === p.rental) || {}).tenant == pt));
  const total = hist.filter(p => p.status === 'Paid').reduce((s, p) => s + p.amount, 0);
  return pg('Payments & due dates', 'See who is due, record rent paid face to face (on its due date or in advance), and review every receipt.', bt('newpay', 'Record payment', '')) +
    `<div class="stats">${stat(peso(sumIn(paidAll, mk)), 'collected this month')}${stat(cnt('Overdue'), 'tenants overdue')}${stat(cnt('Due soon'), 'due within 5 days')}${stat(cnt('Advance paid'), 'paid in advance')}</div>` +
    '<h2>Tenant due dates</h2>' +
    `<div class="toolbar"><div class="pills">${PF.map(x => `<button class="pill${x === f ? ' on' : ''}" data-act="pfilter:${x}">${x}${x === 'All' ? '' : ' (' + cnt(x) + ')'}</button>`).join('')}</div></div>` +
    tbl(['Tenant & room', 'Rent', 'Due day', 'Next due', 'Status', 'Advance paid', ''], dueRows, 'No tenants in this group.') +
    meterView() +
    '<h2>Payment history</h2>' +
    `<div class="toolbar"><label class="sel">Month<input type="month" data-set="pm" value="${pm}"></label><label class="sel">Tenant<select data-set="pt"><option value="">All tenants</option>${tenants.map(id => `<option value="${id}"${String(id) === String(pt) ? ' selected' : ''}>${esc(tn(id))}</option>`).join('')}</select></label>${pm || pt ? bt('pclear', 'Clear filters') : ''}</div>` +
    tbl(['Tenant', 'Room'].concat(PAYH, ['Collected by', 'Status', 'Receipt']), payRows(hist, true), 'No payments match.') +
    `<p class="sum">${hist.length} payment(s) shown. Paid total: <b>${peso(total)}</b></p>`;
};

// [S9.9] NOTIFICATIONS for 'owner' or 'manager'
const notesView = to => pg('Notifications', to === 'owner' ? 'New reservations, repair requests and payments collected by the manager.' : 'New reservations and repair requests.', bt('readall', 'Mark all as read')) +
  tbl(['Date', 'Notification', ''], db.notes.filter(n => n.to === to).reverse().map(n => [n.date, `<b>${esc(n.title)}</b><small>${esc(n.text)}</small>`, n.read ? '' : b('New')]), 'No notifications.');

/* [S9.B] ROLE MENUS: key order here = sidebar order. First key = landing page */
const VS = {
  owner: {
    // [S9.10] OVERVIEW with choosable income (monthly/yearly/overall) and report (monthly/yearly/overall)
    'ow-overview'() {
      const R = db.rooms, occ = R.filter(r => r.status === 'Occupied').length, paid = db.payments.filter(p => p.status === 'Paid');
      const pre = { month: curMonth(), year: curMonth().slice(0, 4), all: '' }[ov.inc];                 // which dates count as income
      const incLbl = { month: 'this month', year: 'this year', all: 'overall' }[ov.inc];
      const overdue = activeRentals().filter(r => sched(r).status === 'Overdue').length;
      const newRes = db.reservations.filter(r => r.status === 'Pending').length, un = unread('owner');
      // report rows: monthly = last 6 months, yearly = each year, overall = one row
      let keys;
      if (ov.rep === 'month') keys = [...Array(6)].map((_, i) => addMonths(curMonth(), -i));
      else if (ov.rep === 'year') { const ys = new Set([curMonth().slice(0, 4)]);[...paid, ...db.expenses].forEach(x => ys.add(x.date.slice(0, 4))); keys = [...ys].sort().reverse() }
      else keys = [''];
      const rows = keys.map(k => { const i = sumIn(paid, k), e = sumIn(db.expenses, k); return [k || 'All time', peso(i), peso(e), peso(i - e)] });
      return pg('Overview', 'Occupancy, income and payment tracking.', picker('inc', 'Show income')) +
        (un ? `<a class="alert" href="#ow-notes">🔔 You have ${un} new notification(s)${newRes ? ', including ' + newRes + ' pending reservation(s)' : ''}. View</a>` : '') +
        `<div class="stats">${stat(occ + ' of ' + R.length + ' (' + (R.length ? Math.round(occ / R.length * 100) : 0) + '%)', 'rooms occupied')}${stat(free().length, 'rooms available')}${stat(peso(sumIn(paid, pre)), 'income ' + incLbl)}${stat(newRes, 'new reservations')}${stat(overdue, 'tenants overdue')}</div>` +
        `<div class="top"><h2>${{ month: 'Monthly', year: 'Yearly', all: 'Overall' }[ov.rep]} report</h2>${picker('rep', 'Report')}</div>` + tbl(['Period', 'Income', 'Expenses', 'Net'], rows, '')
    },
    'ow-rooms': roomsView,
    'ow-reservations': resView,
    // [S9.11] TENANTS: delete only AFTER the rental has ended
    'ow-tenants'() {
      return pg('Tenants', 'Official tenants with their own accounts. A tenant can be deleted only after the rental has ended.') + tbl(['Name', 'Contact', 'Username', 'Room', ''], db.tenants.map(t => {
        const r = db.rentals.find(x => x.tenant === t.id && x.status === 'Active'), u = db.users.find(x => x.id === t.user) || {};
        return [`<b>${esc(t.name)}</b><small>${esc(t.address)}</small>`, `${esc(t.phone)}<small>${esc(t.email)}</small>`, esc(u.username || ''), r ? esc(rn(r.room)) : 'None',
        bt('pw:' + t.user, 'Reset password') + (r ? ' ' + bt('endrent:' + r.id, 'End rental') + ` <button class="btn sm ghost" disabled title="End the rental first">Delete</button>` : ' ' + bt('deltenant:' + t.id, 'Delete'))]
      }), 'No tenants yet.')
    },
    'ow-payments': payView,
    'ow-inspections': inspView,
    'ow-expenses'() { return pg('Expenses', 'Bills and other costs.', bt('newexp', 'Add expense', '')) + tbl(['Date', 'Description', 'Amount'], [...db.expenses].reverse().map(e => [e.date, esc(e.desc), peso(e.amount)]), 'No expenses yet.') },
    'ow-maintenance': maintView,
    'ow-notes': () => notesView('owner'),
    'ow-accounts'() { return pg('Staff accounts', 'The owner has full access. Managers handle rooms, reservations, payments, inspections and maintenance.', bt('newmgr', 'Add manager', '')) + tbl(['Username', 'Role', ''], db.users.filter(u => u.role !== 'tenant').map(u => [esc(u.username), u.role, u.role === 'manager' ? bt('delmgr:' + u.id, 'Remove') : '']), '') }
  },
  manager: {
    'mg-rooms': roomsView, 'mg-reservations': resView, 'mg-payments': payView,
    'mg-inspections': inspView, 'mg-maintenance': maintView, 'mg-notes': () => notesView('manager')
  }
};
// [S9.12] sidebar labels and icons for every page key
const L = { rooms: 'Available rooms', reserve: 'Reserve', status: 'My reservation', tenant: 'My room', 'my-payments': 'Payments', 'my-bills': 'My bills', 'my-maintenance': 'Maintenance', 'my-notices': 'Notices',
  'ow-overview': 'Overview', 'ow-rooms': 'Rooms', 'ow-reservations': 'Reservations', 'ow-tenants': 'Tenants', 'ow-payments': 'Payments & dues', 'ow-inspections': 'Inspections', 'ow-expenses': 'Expenses', 'ow-maintenance': 'Maintenance', 'ow-notes': 'Notifications', 'ow-accounts': 'Accounts',
  'mg-rooms': 'Rooms', 'mg-reservations': 'Reservations', 'mg-payments': 'Payments & dues', 'mg-inspections': 'Inspections', 'mg-maintenance': 'Maintenance', 'mg-notes': 'Notifications' };
const ICON = { tenant: '🛏️', 'my-payments': '💳', 'my-bills': '💡', 'my-maintenance': '🛠️', 'my-notices': '🔔',
  'ow-overview': '📊', 'ow-rooms': '🛏️', 'ow-reservations': '📩', 'ow-tenants': '👥', 'ow-payments': '💳', 'ow-inspections': '🔍', 'ow-expenses': '🧾', 'ow-maintenance': '🛠️', 'ow-notes': '🔔', 'ow-accounts': '🔑',
  'mg-rooms': '🛏️', 'mg-reservations': '📩', 'mg-payments': '💳', 'mg-inspections': '🔍', 'mg-maintenance': '🛠️', 'mg-notes': '🔔' };
const AVATAR = '<svg viewBox="0 0 24 24" fill="#111" aria-hidden="true"><circle cx="12" cy="8" r="4.5"/><path d="M3.5 21c0-4.7 3.8-7.5 8.5-7.5s8.5 2.8 8.5 7.5z"/></svg>';

/* ===== [S10] PAGE SHELLS ============================================ */
// [S10.1] top green band with links. mark=false hides the round logo
const band = (links, cur, mark = true) => `<header class="band${mark ? '' : ' nomark'}">${mark ? '<a class="mark" href="#home"><img src="logo.png" alt="Sampaguita home" width="90" height="90"></a>' : ''}<nav>${links.map(([h, l]) => `<a href="#${h}" class="${h === cur ? 'on' : ''}">${l}</a>`).join('')}</nav></header>`;
const BASE = [['about', 'About us'], ['portal', 'Portals']];
const RESNAV = [['rooms', 'Available rooms'], ['reserve', 'Reserve'], ['status', 'My reservation'], ['portal', 'Portals']];
const wordmark = () => '<div class="titlebar"><h1>SAMPAGUITA</h1><h1 class="r">BOARDINGHOUSE</h1></div>';
const foot = () => '<footer class="foot">&copy; 2026 Sampaguita Boardinghouse. #24 Visayan Village, Tagum City.</footer>';
const PAGES = {
  // [S10.2] #home
  home() { const n = free().length; return band(BASE, 'home') + wordmark() + `<section class="stage"><div class="hero-in"><div class="hero-copy"><p class="lead">A safe, study-ready home steps away from UMTC and Robinsons Tagum.</p><p>Private suites, twin rooms and student bedspaces in a quiet Visayan Village neighborhood, with fiber Wi-Fi, 24/7 CCTV and a live-in caretaker.</p><div class="cta"><a class="btn big" href="#portal">Enter the portals</a><a class="btn big ghost" href="#rooms">${n} room${n === 1 ? '' : 's'} available now</a></div><ul class="facts"><li>24/7 CCTV &amp; caretaker</li><li>200 Mbps fiber Wi-Fi</li><li>4-minute walk to UMTC</li></ul></div><div class="hero-art"><img src="logo.png" alt="Sampaguita flower logo" width="300" height="300"></div></div></section>` + foot() },
  // [S10.3] #about
  about() { return band(BASE, 'about', false) + `<section class="aboutwrap"><img class="about-logo" src="logo.png" alt="Sampaguita logo" width="170" height="170"><h1>A Safe, Study-Ready Home Steps Away from UMTC and Robinsons Tagum</h1><p>Located at #Visayan Village, Tagum City, Sampaguita Boardinghouse was built to give students, board reviewees, and remote professionals a peaceful, well-managed place to call home. Just a 4-minute walk from the University of Mindanao Tagum College (UMTC) and 6 minutes from Robinsons Mall, you get unbeatable everyday convenience without the noise of a busy highway.</p><p>Whether you choose a private air-conditioned suite or a budget-friendly quad bedspace, every room is thoughtfully set up for focus and comfort. Our residence features 200 Mbps mesh fiber Wi-Fi, an air-conditioned study lounge open until midnight during exam weeks, a fully equipped shared pantry, rain-protected roofdeck laundry, and gated parking for bikes and motorcycles. With 24/7 CCTV, RFID smart-gate access, and Ate Rosa, our live-in caretaker on the ground floor, you and your family enjoy complete peace of mind around the clock.</p><div class="cta"><a class="btn" href="#reserve">Reserve a room</a></div></section><section class="contact"><div><b>BOOK AN IN-PERSON OR VIDEO VIEWING TODAY!</b><span>Message us on Facebook or reach us via Mobile / Viber / WhatsApp at +63 917 842 1904. Viewing hours: Mon–Sat, 9:00 AM – 6:00 PM. We typically reply within 2 hours!</span></div></section>` + foot() },
  // [S10.4] #portal  three big buttons = the three portals
  portal() { return band(BASE, 'portal') + wordmark() + `<section class="stage"><a class="pbtn" href="#staff"><b>Owner and Manager’s Portal</b><span>Sign in to your Manager or Admin Account</span></a><a class="pbtn" href="#tenant"><b>Tenant’s Portal</b><span>Sign in as Tenant</span></a><a class="pbtn" href="#rooms"><b>Reservation Portal</b><span>Inquire and Reserve a Room</span></a></section>` + foot() }
};
// [S10.5] login page. k='s' staff (form f-slogin) or 't' tenant (form f-tlogin) -> handled in [S13]
const authPage = k => `<div class="authwrap"><a class="back" href="#portal">&larr; Back to portals</a>
<form id="f-${k}login" class="auth-card">
  <div class="auth-brand">
    <img class="auth-logo" src="logo.png" alt="Sampaguita logo" width="56" height="56">
    <div><span class="eyebrow">${k === 's' ? 'RESTRICTED ADMINISTRATIVE ACCESS' : 'TENANT ACCESS'}</span>
    <h1>${k === 's' ? 'Owner / Manager' : 'Tenant sign in'}</h1></div>
  </div>
  <p class="auth-desc">${k === 's' ? 'Authorized owner and manager accounts only.' : 'Sign in with the login the owner gave you.'}</p>
  <label>Login<input name="username" required placeholder="Enter your login" autocomplete="username"></label>
  <label>Password<input name="password" type="password" required placeholder="Enter your password" autocomplete="current-password"></label>
  <div class="row"><button class="btn">Sign in</button></div>
  <div class="auth-hint"><strong>Welcome back to Sampaguita</strong><br><small>${k === 's' ? 'Reservations, payments and receipts are logged under your session. Always sign out on a shared device.' : 'You can view your room, bills and receipts here.'}</small></div>
</form>
<p class="hint">Forgot your password? Ask the owner to reset it.<br>${k === 's' ? 'Demo: owner / owner123 or manager / manager123.' : 'Demo: maria / tenant123.'} <button type="button" class="link" data-act="reset">Reset demo data</button></p></div>`;// [S10.6] dashboard frame (sidebar + top bar with 🔔 bell + content). bell = {n, href}
const dash = (who, role, keys, cur, html, sub, out, bell) => `<div class="shell"><aside class="side"><div class="logo-ring"><img src="logo.png" alt="Sampaguita logo" width="108" height="108"></div><p class="brand-name">Sampaguita</p><p class="brand-sub">${sub}</p><nav aria-label="Sections">${keys.map(k => `<a href="#${k}" class="${k === cur ? 'on' : ''}"><span class="ic">${ICON[k] || '•'}</span> ${L[k]}</a>`).join('')}</nav><button type="button" class="signout" data-act="${out}">&#x238B; Sign out</button></aside><div class="mainwrap"><div class="topbar"><a class="bell" href="#${bell.href}" title="Notifications">🔔${bell.n ? `<i>${bell.n}</i>` : ''}</a><div class="chip"><b>${esc(who)}</b><small>${role}</small></div><span class="avatar">${AVATAR}</span></div><main>${html}</main></div></div>`;

/* ===== [S11] ROUTER ================================================= */
// [S11.1] reads the #hash in the address and draws the matching page
function render() {
  const h = location.hash.slice(1) || 'home';
  const staff = h === 'staff' || h.startsWith('ow-') || h.startsWith('mg-'), ten = h === 'tenant' || h.startsWith('my-');
  let html, cls = 'pub';
  if (staff) {                                                   // owner/manager portal
    if (!SESS.staff) { html = authPage('s'); cls = 'auth' }
    else { const u = SESS.staff, set = VS[u.role], keys = Object.keys(set), cur = set[h] ? h : keys[0];
      html = dash(u.username, u.role, keys, cur, set[cur](), u.role === 'owner' ? 'Admin Dashboard' : 'Manager Dashboard', 'sout', { n: unread(u.role), href: (u.role === 'owner' ? 'ow' : 'mg') + '-notes' }); cls = 'dash' }
  } else if (ten) {                                              // tenant portal
    if (!SESS.tenant) { html = authPage('t'); cls = 'auth' }
    else { const keys = Object.keys(VT), cur = VT[h] ? h : 'tenant', t = myT();
      html = dash(t ? t.name : SESS.tenant.username, 'tenant', keys, cur, VT[cur](), 'Tenant Portal', 'tout', { n: t ? unread(t.id) : 0, href: 'my-notices' }); cls = 'dash' }
  } else if (VC[h]) { html = band(RESNAV, h) + '<main class="pub">' + VC[h]() + '</main>' + foot() }   // reservation portal
  else html = (PAGES[h] || PAGES.home)();                        // public pages
  if (h !== 'reserve') done = null;
  document.body.className = cls;
  $('#app').innerHTML = html; document.title = HOUSE;
}

/* ===== [S12] ACTIONS (data-act buttons) ============================= */
const A = {
  close() { $('#dlg').close() },                                                                     // [S12.1] close popup
  async reset() { db = await seed(); save(); sset('tenant', null); sset('staff', null); lookup = null; render(); toast('Demo data restored') }, // [S12.2]
  tout() { sset('tenant', null); location.hash = 'portal'; render() },                               // [S12.3] tenant sign out
  sout() { sset('staff', null); location.hash = 'portal'; render() },                                // [S12.4] staff sign out
  pick(v) { pick = v; location.hash = 'reserve'; render() },                                         // [S12.5] "Reserve" on a room card


  /* --- rooms (manager + owner) --- */
  newroom() { dlg('f-room', 'Add room', [['number', 'Room number'], ['type', 'Type', 'select', TYPES], ['rate', 'Monthly rate (₱)', 'number']], 'Add room') },   // [S12.7] -> f-room
  editroom(v) { const r = db.rooms.find(x => x.id == v); dlg('f-editroom', 'Edit room ' + esc(r.number), [['id', '', 'hidden', null, r.id], ['number', 'Room name / number', 'text', null, r.number], ['type', 'Type', 'select', TYPES, r.type], ['rate', 'Monthly rate (₱)', 'number', null, r.rate]], 'Save changes') }, // [S12.8] -> f-editroom
  rtoggle(v) { const r = db.rooms.find(x => x.id == v); r.status = r.status === 'Available' ? 'Maintenance' : 'Available'; save(); render() },        // [S12.9]
  delroom(v) { const r = db.rooms.find(x => x.id == v); if (r.status !== 'Available') { toast('Only an Available room can be deleted'); return } askDlg('Delete room ' + esc(r.number) + '?', 'This cannot be undone.', 'delroomok:' + r.id) }, // [S12.10] step 1: ask
  delroomok(v) { const r = db.rooms.find(x => x.id == v); if (!r || r.status !== 'Available') { A.close(); toast('Room is not available, so it cannot be deleted'); return }
    db.gone.rooms[r.id] = r.number; db.rooms = db.rooms.filter(x => x.id !== r.id);                  // [S12.11] step 2: delete (name kept for old records)  [BACKEND] DELETE /rooms/:id
    A.close(); save(); render(); toast('Room deleted') },

  /* --- reservations --- */
  contact(v) { db.reservations.find(x => x.id == v).status = 'Contacted'; save(); render(); toast('Marked as contacted') },    // [S12.12]
  cancelres(v) { const s = db.reservations.find(x => x.id == v); s.status = 'Cancelled'; const rm = db.rooms.find(x => x.id === s.room); if (rm && rm.status === 'Reserved') rm.status = 'Available'; save(); render() }, // [S12.13]
  confpay(v) { const s = db.reservations.find(x => x.id == v), rm = db.rooms.find(x => x.id === s.room); dlg('f-confirm', 'Confirm payment: ' + esc(s.name), [['res', '', 'hidden', null, s.id], ['amount', 'Amount received (₱)', 'number', null, rm.rate], ['method', 'Method', 'select', ['Cash (face to face)', 'GCash']], ['username', 'Tenant login'], ['password', 'Tenant password', 'password']], 'Confirm and create account') }, // [S12.14] -> f-confirm

  /* --- tenants --- */
  pw(v) { dlg('f-pw', 'Reset tenant password', [['user', '', 'hidden', null, v], ['password', 'New password', 'password']], 'Save password') },     // [S12.15]
  endrent(v) { const r = db.rentals.find(x => x.id == v); r.status = 'Ended'; r.end = today(); db.rooms.find(x => x.id === r.room).status = 'Available'; save(); render(); toast('Rental ended. The tenant can now be deleted.') }, // [S12.16]
  deltenant(v) { const t = db.tenants.find(x => x.id == v); if (hasActive(t.id)) { toast('End the rental first'); return } askDlg('Delete tenant ' + esc(t.name) + '?', 'The tenant account is removed. Past receipts stay in the records.', 'deltenantok:' + t.id) }, // [S12.17] step 1
  deltenantok(v) { const t = db.tenants.find(x => x.id == v); if (!t || hasActive(t.id)) { A.close(); toast('Rental is not ended yet'); return }
    db.gone.tenants[t.id] = t.name; db.tenants = db.tenants.filter(x => x.id !== t.id); db.users = db.users.filter(u => u.id !== t.user); // [S12.18] step 2  [BACKEND] DELETE /tenants/:id
    A.close(); save(); render(); toast('Tenant deleted') },

  /* --- payments --- */
  // [S12.19] open payment form. v (optional) = rental id to preselect (from Due dates page) -> f-pay
  newpay(v) { const rs = activeRentals(); if (!rs.length) { toast('No active rentals yet'); return }
    const sel = rs.find(x => x.id == v) || rs[0], s = sched(sel);
    dlg('f-pay', 'Record payment', [['rental', 'Tenant', 'select', rs.map(r => [r.id, rn(r.room) + ' - ' + tn(r.tenant)]), sel.id], ['amount', 'Amount (₱)', 'number', null, sel.rent], ['method', 'Method', 'select', ['Cash (face to face)', 'GCash']],
      ['kind', 'Payment note', 'select', [['Rent due', 'Payment on its due date'], ['Advance', 'Advance payment']], s.month > curMonth() ? 'Advance' : 'Rent due'], ['period', 'Rent for month', 'month', null, s.month], ['note', 'Extra note (optional)', 'text', null, '', true]], 'Save payment') },
  receipt(v) { const p = db.payments.find(x => x.id == v), r = db.rentals.find(x => x.id === p.rental) || {};                // [S12.20] receipt popup
    $('#dlg').innerHTML = `<h2>Receipt ${esc(p.receipt)}</h2><p class="sub" style="margin:0">${esc(HOUSE)}</p><table class="rc"><tr><td>Date</td><td>${p.date}</td></tr><tr><td>Received from</td><td>${esc(tn(r.tenant))}</td></tr><tr><td>Room</td><td>${esc(rn(r.room))}</td></tr><tr><td>For</td><td>${p.kind === 'Utility' ? 'Utility bill' : per(p)} (${esc(p.kind || 'Rent due')})</td></tr>${p.note ? `<tr><td>Note</td><td>${esc(p.note)}</td></tr>` : ''}<tr><td>Method</td><td>${esc(p.method)}</td></tr><tr><td>Collected by</td><td>${esc(p.by || '')}</td></tr><tr><td>Status</td><td>${p.status}</td></tr><tr><td><b>Amount</b></td><td><b>${peso(p.amount)}</b></td></tr></table><div class="row"><button class="btn" data-act="close">Close</button></div>`; $('#dlg').showModal() },

  /* --- expenses, managers --- */
  newexp() { dlg('f-exp', 'Add expense', [['desc', 'Description'], ['amount', 'Amount (₱)', 'number'], ['date', 'Date', 'date', null, today()]], 'Save expense') },   // [S12.21]
  newmgr() { dlg('f-mgr', 'Add manager', [['username', 'Login'], ['password', 'Password', 'password']], 'Add manager') },                                           // [S12.22]
  delmgr(v) { db.users = db.users.filter(u => u.id != v); save(); render() },                                                                                       // [S12.23]

  /* --- maintenance --- */
  newmaint() { dlg('f-maint', 'New request', [['desc', 'What needs fixing?']], 'Send request') },                                                                   // [S12.24] tenant
  newlog() { dlg('f-log', 'Log request', [['loc', 'Location (room or area)'], ['priority', 'Priority', 'select', ['Normal', 'Urgent']], ['desc', 'What needs to be done?']], 'Save log') },   // [S12.25a] staff log -> f-log
  advance(v) { const m = db.maint.find(x => x.id == v); m.status = { Open: 'Done', 'In progress': 'Done', Done: 'Open' }[m.status]; save(); render() },        // [S12.25]

  /* --- inspections --- */
  newinsp() { const rs = activeRentals(); if (!rs.length) { toast('No active tenants to inspect'); return }                                                         // [S12.27] -> f-insp
    dlg('f-insp', 'Schedule inspection', [['rental', 'Tenant', 'select', rs.map(r => [r.id, rn(r.room) + ' - ' + tn(r.tenant)])], ['date', 'Date', 'date', null, today()], ['time', 'Time', 'time', null, '10:00'], ['purpose', 'Purpose', 'select', ['Routine room inspection', 'Repair check', 'Move-out inspection']], ['note', 'Note to tenant (optional)', 'text', null, '', true]], 'Schedule and notify') },
  insp(v) { const [op, id] = v.split(':'), i = db.inspections.find(x => x.id == id), r = db.rentals.find(x => x.id === i.rental), t = db.tenants.find(x => x.id === r.tenant);   // [S12.28] done / cancel
    i.status = op === 'done' ? 'Done' : 'Cancelled';
    if (op === 'cancel' && t) { const m = `Your room inspection on ${i.date} at ${i.time} was cancelled.`; notify(t.id, 'Inspection cancelled', m); sendMail(t.email, 'Inspection cancelled - ' + HOUSE, m) }
    save(); render() },

  /* --- payments & dues page --- */
  pfilter(v) { ov.pf = v; render() },                                                                                 // [S12.29] due-date pill filter
  pclear() { ov.pm = ''; ov.pt = ''; render() },                                                                      // [S12.30] clear history filters
  // [S12.31] pending (e.g. GCash) payment -> received. Manager action notifies the owner
  payok(v) { const p = db.payments.find(x => x.id == v); p.status = 'Paid'; p.date = today(); p.by = SESS.staff.username;
    if (SESS.staff.role === 'manager') { const r = db.rentals.find(x => x.id === p.rental) || {}; notify('owner', 'Payment received by manager', `${SESS.staff.username} marked ${peso(p.amount)} from ${tn(r.tenant)} as received (${p.receipt}).`) }
    save(); render(); toast('Payment marked received') },

  /* --- electricity & water bills --- */
  setrate() { dlg('f-rate', 'Electricity & water rates', [['rate', 'Electricity rate per kWh (₱)', 'number', null, db.meterRate], ['wrate', 'Water rate per m³ (₱)', 'number', null, db.waterRate]], 'Save rates') },   // [S12.32] -> f-rate (also updates unpaid bills)
  // [S12.33] v = "rentalId:month". Notify tenant (portal + email) with the total due
  sendbill(v) { const [id, m] = v.split(':'), r = db.rentals.find(y => y.id == id), x = db.readings.find(y => y.rental === r.id && y.month === m), t = db.tenants.find(y => y.id === r.tenant), c = billCalc(r, x);
    const msg = `Bill ${m}: rent ${peso(r.rent)} + electricity ${peso(c.elec)} (${c.eu} kWh) + water ${peso(c.water)} (${c.wu} m³) = ${peso(c.total)} due.`;
    notify(t.id, 'New bill: ' + m, msg); sendMail(t.email, 'Your bill for ' + m + ' - ' + HOUSE, `Hi ${t.name}, ${msg}`); toast('Bill sent to ' + t.name + ' (portal + ' + t.email + ')') },
  // [S12.34] mark paid: rent receipt (if that month is not yet paid) + one utility receipt for electricity + water.  [BACKEND] POST /readings/:id/pay
  billpay(v) { const [id, m] = v.split(':'), r = db.rentals.find(y => y.id == id), x = db.readings.find(y => y.rental === r.id && y.month === m), c = x && billCalc(r, x);
    if (!x || !c.has || !c.ok) { toast('Enter valid readings first'); return }
    const util = c.elec + c.water, rentPaid = db.payments.some(p => p.rental === r.id && p.status === 'Paid' && p.kind !== 'Utility' && per(p) === m);
    if (!rentPaid) pay(r.id, r.rent, 'Cash (face to face)', { kind: m > curMonth() ? 'Advance' : 'Rent due', period: m, note: 'With utility bill' });
    if (util > 0) pay(r.id, util, 'Cash (face to face)', { kind: 'Utility', period: '', note: `Electricity ${c.eu} kWh + water ${c.wu} m³ (${m})` });
    x.status = 'Paid'; save(); render(); toast('Marked paid. Receipts created' + (SESS.staff && SESS.staff.role === 'manager' ? '. Owner notified.' : '')) },
  // [S12.35] billing slip popup (staff and tenant)
  slip(v) { const [id, m] = v.split(':'), r = db.rentals.find(y => y.id == id), x = db.readings.find(y => y.rental === r.id && y.month === m); if (!x) { toast('No bill for this month yet'); return } const c = billCalc(r, x);
    $('#dlg').innerHTML = `<h2>Billing slip ${m}</h2><p class="sub" style="margin:0">${esc(HOUSE)}</p><table class="rc"><tr><td>Tenant</td><td>${esc(tn(r.tenant))}</td></tr><tr><td>Room</td><td>${esc(rn(r.room))}</td></tr><tr><td>Monthly rent</td><td>${peso(r.rent)}</td></tr><tr><td>Electricity meter</td><td>${x.prev} to ${x.curr === '' ? '-' : x.curr} (${c.eu} kWh)</td></tr><tr><td>Electricity @ ${peso(x.rate || db.meterRate)}/kWh</td><td>${peso(c.elec)}</td></tr><tr><td>Water meter</td><td>${x.wprev} to ${x.wcurr === '' ? '-' : x.wcurr} (${c.wu} m³)</td></tr><tr><td>Water @ ${peso(x.wrate || db.waterRate)}/m³</td><td>${peso(c.water)}</td></tr><tr><td><b>Total due</b></td><td><b>${peso(c.total)}</b></td></tr><tr><td>Status</td><td>${x.status}</td></tr></table><div class="row"><button class="btn" data-act="close">Close</button></div>`; $('#dlg').showModal() },

  /* --- notifications --- */
  // [S12.32] mark as read for whoever is viewing (staff role or tenant)
  readall() { const h = location.hash.slice(1), st = h.startsWith('ow-') || h.startsWith('mg-'), t = myT(), to = st ? (SESS.staff && SESS.staff.role) : (t && t.id); db.notes.filter(n => n.to === to).forEach(n => n.read = true); save(); render() }
};

/* ===== [S13] EVENT WIRING =========================================== */
// [S13.1] any element with data-act="name:value" runs A.name(value)
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (!el) return; const s = el.dataset.act, i = s.indexOf(':'), a = i < 0 ? s : s.slice(0, i), v = i < 0 ? '' : s.slice(i + 1); if (A[a]) A[a](v, el) });
// [S13.2] "change" events: (a) data-set="key" stores the value in ov[key] (filters, month) (b) meter inputs saved when you leave the field
document.addEventListener('change', e => {
  const el = e.target, k = el.dataset && el.dataset.set;
  if (k) { ov[k] = el.value; render(); return }
  if (el.classList && el.classList.contains('meter')) {                                  // [S13.3] meter input. data-f = prev | curr | wprev | wcurr
    const r = db.rentals.find(y => y.id == el.dataset.rental), m = el.dataset.month, f = el.dataset.f;
    let x = db.readings.find(y => y.rental === r.id && y.month === m);
    if (!x) { const b0 = readOf(r, m); x = { id: nid(), rental: r.id, month: m, prev: b0.prev, curr: '', wprev: b0.wprev, wcurr: '', rate: db.meterRate, wrate: db.waterRate, status: 'Unpaid' }; db.readings.push(x) }
    if (x.status === 'Paid') { toast('Already paid. Cannot edit.'); render(); return }
    x[f] = el.value === '' ? (f === 'curr' || f === 'wcurr' ? '' : 0) : +el.value;
    const c = billCalc(r, x); if (!c.ok) toast('A current reading is lower than the previous one');
    save(); render() }                                                                    // [BACKEND] PUT /readings
});
// [S13.4] every form submit. Each "else if" is one form. [BACKEND] each branch becomes one fetch() call
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)); let m = 'Saved';
  if (f.id === 'f-slogin' || f.id === 'f-tlogin') {                                      // login  [BACKEND] POST /auth/login
    const st = f.id === 'f-slogin', hs = await sha(d.password), u = db.users.find(x => x.username === d.username.trim() && x.password === hs && (st ? x.role === 'owner' || x.role === 'manager' : x.role === 'tenant'));
    if (!u) { toast('Wrong login or password'); return } sset(st ? 'staff' : 'tenant', u); m = 'Welcome, ' + u.username }
  else if (f.id === 'f-res') {                                                          // public reservation  [BACKEND] POST /reservations
    const rm = db.rooms.find(x => x.id === +d.room); if (!rm || rm.status !== 'Available') { toast('That room was just taken. Please pick another.'); render(); return }
    db.reservations.push({ id: nid(), name: d.name.trim(), phone: d.phone.trim(), email: d.email.trim(), address: d.address.trim(), room: rm.id, rdate: today(), move: d.move, status: 'Pending' }); rm.status = 'Reserved';
    notify('owner', 'New reservation', `${d.name.trim()} reserved Room ${rm.number} (move-in ${d.move}).`); notify('manager', 'New reservation', `${d.name.trim()} reserved Room ${rm.number}. Please contact them.`); // bell notifications
    done = { name: d.name.trim(), phone: d.phone.trim() }; lookup = { email: d.email.trim().toLowerCase(), phone: digits(d.phone) }; pick = ''; m = 'Reservation sent' }
  else if (f.id === 'f-look') { lookup = { email: d.email.trim().toLowerCase(), phone: digits(d.phone) }; m = 'Status updated' }   // status lookup
  else if (f.id === 'f-room') { db.rooms.push({ id: nid(), number: d.number.trim(), type: d.type, rate: +d.rate, status: 'Available' }); $('#dlg').close(); m = 'Room added' }   // add room  [BACKEND] POST /rooms
  else if (f.id === 'f-editroom') {                                                     // edit room name/type/rate  [BACKEND] PUT /rooms/:id
    const n = d.number.trim(); if (db.rooms.some(x => x.id !== +d.id && x.number.toLowerCase() === n.toLowerCase())) { toast('That room name already exists'); return }
    const r = db.rooms.find(x => x.id === +d.id); r.number = n; r.type = d.type; r.rate = +d.rate;       // existing rentals keep their own agreed rent
    $('#dlg').close(); m = 'Room updated' }
  else if (f.id === 'f-confirm') {                                                      // confirm reservation payment: creates login + tenant + rental + payment
    const s = db.reservations.find(x => x.id === +d.res), un = d.username.trim();
    if (db.users.some(x => x.username === un)) { toast('That login is taken'); return }
    const u = { id: nid(), username: un, password: await sha(d.password), role: 'tenant' }; db.users.push(u);
    const t = { id: nid(), user: u.id, name: s.name, phone: s.phone, email: s.email, address: s.address, date: today() }; db.tenants.push(t);
    const rm = db.rooms.find(x => x.id === s.room), rt = { id: nid(), tenant: t.id, room: rm.id, start: s.move, end: '', rent: rm.rate, dueDay: +s.move.slice(8, 10), status: 'Active' }; db.rentals.push(rt);
    rm.status = 'Occupied'; s.status = 'Confirmed';
    const pm = s.move.slice(0, 7); pay(rt.id, +d.amount, d.method, { kind: pm > curMonth() ? 'Advance' : 'Rent due', period: pm, note: 'First payment (reservation)' });  // manager version notifies owner
    $('#dlg').close(); m = 'Payment confirmed. Tenant account created for ' + un }
  else if (f.id === 'f-pw') { db.users.find(x => x.id === +d.user).password = await sha(d.password); $('#dlg').close(); m = 'Password changed' }
  else if (f.id === 'f-pay') {                                                          // record rent payment  [BACKEND] POST /payments
    if (db.payments.some(x => x.rental === +d.rental && x.status === 'Paid' && x.kind !== 'Utility' && per(x) === d.period)) { toast('Rent for ' + d.period + ' is already paid'); return }   // no double payment for one month
    pay(+d.rental, +d.amount, d.method, { kind: d.kind, period: d.period, note: (d.note || '').trim() }); $('#dlg').close(); m = 'Payment recorded with receipt' + (SESS.staff && SESS.staff.role === 'manager' ? '. Owner notified.' : '') }
  else if (f.id === 'f-exp') { db.expenses.push({ id: nid(), user: SESS.staff.id, desc: d.desc.trim(), amount: +d.amount, date: d.date }); $('#dlg').close(); m = 'Expense saved' }
  else if (f.id === 'f-mgr') { const un = d.username.trim(); if (db.users.some(x => x.username === un)) { toast('That login is taken'); return } db.users.push({ id: nid(), username: un, password: await sha(d.password), role: 'manager' }); $('#dlg').close(); m = 'Manager added' }
  else if (f.id === 'f-maint') { const r = myRent(); db.maint.push({ id: nid(), rental: r.id, desc: d.desc.trim(), date: today(), status: 'Open', priority: 'Normal' }); notify('manager', 'New repair request', `Room ${rn(r.room)}: ${d.desc.trim()}`); notify('owner', 'New repair request', `Room ${rn(r.room)}: ${d.desc.trim()}`); $('#dlg').close(); m = 'Request sent' }
  else if (f.id === 'f-rate') { db.meterRate = +d.rate; db.waterRate = +d.wrate; db.readings.filter(x => x.status !== 'Paid').forEach(x => { x.rate = +d.rate; x.wrate = +d.wrate }); $('#dlg').close(); m = 'Rates updated for unpaid bills' }   // rates
  else if (f.id === 'f-log') { db.maint.push({ id: nid(), loc: d.loc.trim(), desc: d.desc.trim(), priority: d.priority, date: today(), status: 'Open' }); $('#dlg').close(); m = 'Logged' }   // caretaker log
  else if (f.id === 'f-insp') {                                                         // schedule inspection -> tenant portal notice + Gmail  [BACKEND] POST /inspections
    const r = db.rentals.find(x => x.id === +d.rental), t = db.tenants.find(x => x.id === r.tenant), note = (d.note || '').trim();
    db.inspections.push({ id: nid(), rental: r.id, date: d.date, time: d.time, purpose: d.purpose, note, status: 'Scheduled', by: SESS.staff.username });
    const msg = `Room ${rn(r.room)}: ${d.purpose} on ${d.date} at ${d.time}.${note ? ' Note: ' + note : ''}`;
    notify(t.id, 'Room inspection scheduled', msg); sendMail(t.email, 'Room inspection schedule - ' + HOUSE, `Hi ${t.name}, ${msg}`);
    $('#dlg').close(); m = 'Inspection scheduled. Notice posted and email sent to ' + t.email }
  save(); render(); toast(m);
});
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0) });   // [S13.5] page change

/* ===== [S14] BOOT =================================================== */
// [S14.1] load saved data (or demo data), restore login, draw page.  [BACKEND] replace with: db = await (await fetch('/api/bootstrap')).json()
(async () => {
  try { db = JSON.parse(localStorage.getItem(KEY)) } catch (e) {}
  if (!db || !db.rooms) { db = await seed(); save() }
  SESS = { tenant: sget('tenant'), staff: sget('staff') };
  render();
})();
