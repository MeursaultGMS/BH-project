"""
SAMPAGUITA BOARDINGHOUSE PORTAL - backend (Flask + MySQL)

 every block has a label. Press Ctrl+F and search it.
  [B1] Setup                 [B2] Input checks            [B3] Security (limits, login state)
  [B4] Business logic        [B5] Bootstrap (what each person may see)
  [B6] Login routes          [B7] Rooms                   [B8] Reservations
  [B9] Tenants + accounts    [B10] Payments + expenses    [B11] Meters + bills
  [B12] Maintenance, inspections, notifications           [B13] Frontend files + errors

HOW IT WORKS WITH THE FRONTEND
  Browser (app.js + api.js)  JSON  this file  SQL  MySQL
  * GET /api/bootstrap sends the data the signed-in person is allowed to see, shaped exactly
    like the old localStorage "db", so the page-drawing code in app.js did not need to change.
  * Every button/form calls one POST/PUT/DELETE route below. The server checks the role, checks
    the input, changes MySQL inside one transaction, then api.js reloads /api/bootstrap.
"""
import logging
import re
import smtplib
import threading
import time
from collections import defaultdict, deque
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from email.message import EmailMessage
from functools import wraps
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import mysql.connector
from flask import Flask, g, jsonify, request, send_from_directory, session
from flask.json.provider import DefaultJSONProvider
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

import config
import database
from database import ex, q, q1

# ===== [B1] SETUP ==================================================
if len(config.SECRET_KEY) < 32:
    raise SystemExit('SECRET_KEY is missing or too short (need 32+ characters).\n'
                     'Create one with:  python -c "import secrets; print(secrets.token_hex(32))"\n'
                     'and put it in your .env file.')

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
log = logging.getLogger('sampaguita')
TZ = ZoneInfo(config.TIMEZONE)


def _json_default(o):
    if isinstance(o, Decimal):                    
        return int(o) if o == o.to_integral_value() else float(o)
    if isinstance(o, date):                      
        return o.isoformat()
    raise TypeError(f'Cannot serialise {type(o)}')


class Provider(DefaultJSONProvider):
    default = staticmethod(_json_default)
    sort_keys = False


# the frontend files live in ./public  (index.html, app.js, api.js, style.css, images)
app = Flask(__name__, static_folder='public', static_url_path='')
app.json = Provider(app)
app.config.update(
    SECRET_KEY=config.SECRET_KEY,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_SECURE=config.COOKIE_SECURE,
    PERMANENT_SESSION_LIFETIME=timedelta(hours=config.SESSION_HOURS),
    MAX_CONTENT_LENGTH=64 * 1024,
)
if config.TRUST_PROXY:
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.teardown_appcontext(database.close)

TYPES = ('Single', 'Studio', 'Bedspace')
METHODS = ('Cash (face to face)', 'GCash')
PURPOSES = ('Routine room inspection', 'Repair check', 'Move-out inspection')
PRIORITIES = ('Normal', 'Urgent')
KINDS = ('Rent due', 'Advance')
STAFF_ROLES = ('owner', 'manager')

# ===== [B2] INPUT CHECKS ===========================================
USERNAME_RE = re.compile(r'^[A-Za-z0-9_.-]{3,50}$')
EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
MONTH_RE = re.compile(r'^\d{4}-(0[1-9]|1[0-2])$')
TIME_RE = re.compile(r'^([01]\d|2[0-3]):[0-5]\d$')


class ApiError(Exception):
    """Raise this to send a readable error to the browser (shown in the toast)."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


def today():
    return datetime.now(TZ).date()


def cur_month():
    return today().strftime('%Y-%m')


def digits(s):
    return re.sub(r'\D', '', str(s))


def fmt(n):                                         
    n = Decimal(n)
    return str(int(n)) if n == n.to_integral_value() else format(n.normalize(), 'f')


def peso(n):                                         # same look as the frontend peso()
    n = Decimal(n)
    return '₱{:,.0f}'.format(n) if n == n.to_integral_value() else '₱{:,.2f}'.format(n)


def body():
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        raise ApiError('Invalid request.')
    return d


def get_text(d, key, label, max_len=100, required=True):
    v = d.get(key)
    v = '' if v is None else v
    if not isinstance(v, (str, int, float)) or isinstance(v, bool):
        raise ApiError(f'{label} is invalid.')
    v = str(v).strip()
    if required and not v:
        raise ApiError(f'{label} is required.')
    if len(v) > max_len:
        raise ApiError(f'{label} is too long (max {max_len} characters).')
    return v


def get_num(d, key, label, positive=True, maximum=10_000_000):
    try:
        v = Decimal(str(d.get(key)).strip())
    except (InvalidOperation, ValueError):
        raise ApiError(f'{label} must be a number.')
    if not v.is_finite():
        raise ApiError(f'{label} must be a number.')
    if v < 0 or (positive and v == 0):
        raise ApiError(f'{label} must be greater than zero.' if positive else f'{label} cannot be negative.')
    if v > maximum:
        raise ApiError(f'{label} is too large.')
    return v.quantize(Decimal('0.01'))


def get_date(d, key, label, not_past=False):
    try:
        v = date.fromisoformat(get_text(d, key, label, 10))
    except ValueError:
        raise ApiError(f'{label} is not a valid date.')
    if not_past and v < today():
        raise ApiError(f'{label} cannot be in the past.')
    return v


def get_month(d, key, label):
    v = get_text(d, key, label, 7)
    if not MONTH_RE.match(v):
        raise ApiError(f'{label} must look like 2026-12.')
    return v


def get_choice(d, key, label, options):
    v = get_text(d, key, label, 60)
    if v not in options:
        raise ApiError(f'{label} is not allowed.')
    return v


def get_int(v, label='Value'):
    try:
        if isinstance(v, bool):
            raise ValueError
        return int(v)
    except (TypeError, ValueError):
        raise ApiError(f'{label} is invalid.')


def get_username(d):
    v = get_text(d, 'username', 'Login', 50)
    if not USERNAME_RE.match(v):
        raise ApiError('Login must be 3 to 50 characters: letters, numbers, dot, dash or underscore.')
    return v


def get_password(d, key='password'):
    v = d.get(key)
    if not isinstance(v, str) or not 8 <= len(v) <= 128:
        raise ApiError('Password must be 8 to 128 characters.')
    return v


def not_found(what='Record'):
    raise ApiError(f'{what} not found.', 404)


# ===== [B3] SECURITY: rate limits + who is signed in ===============
class Limiter:
    
    def __init__(self):
        self.hits, self.lock = defaultdict(deque), threading.Lock()

    def _trim(self, key, window):
        dq, now = self.hits[key], time.monotonic()
        while dq and now - dq[0] > window:
            dq.popleft()
        return dq

    def check(self, key, limit, window):
        with self.lock:
            if len(self._trim(key, window)) >= limit:
                raise ApiError('Too many attempts. Please wait a few minutes and try again.', 429)

    def hit(self, key, window=3600):
        with self.lock:
            self._trim(key, window).append(time.monotonic())
            if len(self.hits) > 5000:                       # forget old keys so memory stays small
                for k in [k for k, v in self.hits.items() if not v]:
                    del self.hits[k]

    def clear(self, key):
        with self.lock:
            self.hits.pop(key, None)


LIMIT = Limiter()
DUMMY_HASH = generate_password_hash('not-a-real-password')   # keeps login timing the same for unknown users


def client_ip():
    return request.remote_addr or '?'


def session_user(kind):
    """kind = 'staff' or 'tenant'.
    Re-reads the user from MySQL on every request, so removing an
    account (or changing its role) takes effect immediately."""
    cache = g.setdefault('_users', {})
    if kind not in cache:
        uid, u = session.get(kind), None
        if uid:
            u = q1('SELECT id, username, role FROM users WHERE id=%s', (uid,))
            if u and (u['role'] in STAFF_ROLES) != (kind == 'staff'):
                u = None
        cache[kind] = u
    return cache[kind]


def endpoint(rule, methods, auth=None):
    """Registers a route. auth: None = public | 'staff' = owner or manager | 'owner' | 'tenant'.
    The route runs in one DB transaction: committed if it returns normally, rolled back on any error."""
    def deco(fn):
        @wraps(fn)
        def view(*a, **kw):
            g.me = session_user('tenant' if auth == 'tenant' else 'staff') if auth else None
            if auth and not g.me:
                raise ApiError('Please sign in again.', 401)
            if auth == 'owner' and g.me['role'] != 'owner':
                raise ApiError('Only the owner can do this.', 403)
            out = fn(*a, **kw) or {}
            database.conn().commit()
            flush_mail()
            return jsonify({'ok': True, **out})
        app.add_url_rule(rule, endpoint=fn.__name__, view_func=view, methods=methods)
        return fn
    return deco


def is_manager():
    return bool(g.me) and g.me['role'] == 'manager'


# ===== [B4] BUSINESS LOGIC =========================================
def setting(name):
    return q1('SELECT `value` FROM settings WHERE name=%s', (name,))['value']


def next_receipt():
    """Atomic counter: two people paying at the same second can never get the same receipt number."""
    ex("UPDATE counters SET `value` = LAST_INSERT_ID(`value` + 1) WHERE name='receipt'")
    return 'R-%04d' % q1('SELECT LAST_INSERT_ID() AS n')['n']


def notify(to, title, text):
    """to = 'owner' | 'manager' | tenant id (int)."""
    if isinstance(to, int):
        ex('INSERT INTO notifications (to_tenant, title, body, created_on) VALUES (%s,%s,%s,%s)', (to, title, text, today()))
    else:
        ex('INSERT INTO notifications (to_role, title, body, created_on) VALUES (%s,%s,%s,%s)', (to, title, text, today()))


def send_mail(to, subject, text):
    """Always saved to the `emails` table. If SMTP is set up in .env it is also really sent (after commit)."""
    if not to:
        return
    mid = ex('INSERT INTO emails (to_address, subject, body, sent_on, status) VALUES (%s,%s,%s,%s,%s)',
             (to, subject, text, today(), 'outbox'))
    if config.SMTP_HOST:
        g.setdefault('mail_queue', []).append((mid, to, subject, text))


def mail_note():
    return '' if config.SMTP_HOST else ' (email saved to the outbox only: SMTP is not set up)'


def flush_mail():
    items = g.pop('mail_queue', None)
    if items:
        threading.Thread(target=_deliver, args=(items,), daemon=True).start()


def _deliver(items):
    cx = database.connect()
    try:
        for mid, to, subject, text in items:
            status = 'sent'
            try:
                msg = EmailMessage()
                msg['From'], msg['To'], msg['Subject'] = config.SMTP_FROM, to, subject
                msg.set_content(text)
                smtp = smtplib.SMTP_SSL if config.SMTP_PORT == 465 else smtplib.SMTP
                with smtp(config.SMTP_HOST, config.SMTP_PORT, timeout=15) as s:
                    if config.SMTP_PORT != 465:
                        s.starttls()
                    if config.SMTP_USER:
                        s.login(config.SMTP_USER, config.SMTP_PASSWORD)
                    s.send_message(msg)
            except Exception:
                log.exception('Email %s to %s failed', mid, to)
                status = 'failed'
            with database.cursor(cx) as c:
                c.execute('UPDATE emails SET status=%s WHERE id=%s', (status, mid))
            cx.commit()
    finally:
        cx.close()


def rental_info(rid):
    return q1('SELECT r.id, r.tenant_id, r.room_id, r.rent, r.status, t.name AS tenant_name, t.email AS tenant_email, '
              'rm.`number` AS room_number FROM rentals r JOIN tenants t ON t.id=r.tenant_id '
              'JOIN rooms rm ON rm.id=r.room_id WHERE r.id=%s', (rid,))


def active_rental(d, key='rental'):
    r = rental_info(get_int(d.get(key), 'Tenant'))
    if not r:
        not_found('Rental')
    if r['status'] != 'Active':
        raise ApiError('That rental is not active.', 409)
    q1('SELECT id FROM rentals WHERE id=%s FOR UPDATE', (r['id'],))      # one change at a time per rental
    return r


def pay(rental_id, amount, method, kind='Rent due', period=None, note=''):
    """Record a PAID payment + receipt. A manager collecting it notifies the owner."""
    receipt = next_receipt()
    by = g.me['username']
    ex('INSERT INTO payments (rental_id, amount, paid_on, method, status, receipt, kind, period, note, collected_by) '
       "VALUES (%s,%s,%s,%s,'Paid',%s,%s,%s,%s,%s)",
       (rental_id, amount, today(), method, receipt, kind, period or None, note, by))
    if is_manager():
        r = rental_info(rental_id)
        notify('owner', 'Payment collected by manager',
               f"{by} collected {peso(amount)} from {r['tenant_name']} (Room {r['room_number']}), receipt {receipt}.")
    return receipt


READING_SQL = ('SELECT id, rental_id AS rental, `month`, prev_kwh AS prev, curr_kwh AS curr, prev_water AS wprev, '
               'curr_water AS wcurr, rate, water_rate AS wrate, status FROM meter_readings')


def last_curr(rental_id, m, col):
    """Last saved current reading before month m = this month's 'previous' reading."""
    row = q1(f'SELECT {col} AS v FROM meter_readings WHERE rental_id=%s AND `month`<%s AND {col} IS NOT NULL '
             'ORDER BY `month` DESC LIMIT 1', (rental_id, m))
    return row['v'] if row else Decimal('0.00')


def bill_calc(rent, x):
    """usage x rate. total due = rent + electricity + water. ok=False if a current reading is below the previous."""
    zero = Decimal('0.00')
    eu = x['curr'] - x['prev'] if x['curr'] is not None else zero
    wu = x['wcurr'] - x['wprev'] if x['wcurr'] is not None else zero
    ok = eu >= 0 and wu >= 0
    has = x['curr'] is not None or x['wcurr'] is not None
    elec = (eu * x['rate']).quantize(Decimal('0.01')) if ok else zero
    water = (wu * x['wrate']).quantize(Decimal('0.01')) if ok else zero
    return {'eu': eu, 'wu': wu, 'ok': ok, 'has': has, 'elec': elec, 'water': water, 'total': rent + elec + water}


# ===== [B5] BOOTSTRAP: what each person may see ====================
ROOMS_SQL = 'SELECT id, `number`, type, rate, status FROM rooms WHERE deleted_at IS NULL'
TENANTS_SQL = ('SELECT id, user_id AS `user`, name, phone, email, address, joined AS `date` '
               'FROM tenants WHERE deleted_at IS NULL')
RESERVATIONS_SQL = ('SELECT id, name, phone, email, address, room_id AS room, reserved_on AS rdate, '
                    'move_in AS `move`, status FROM reservations')
RENTALS_SQL = ('SELECT id, tenant_id AS tenant, room_id AS room, start_date AS `start`, end_date AS `end`, rent, '
               'due_day AS dueDay, status FROM rentals')
PAYMENTS_SQL = ('SELECT id, rental_id AS rental, amount, paid_on AS `date`, method, status, receipt, kind, period, '
                'note, collected_by AS `by` FROM payments')
EXPENSES_SQL = 'SELECT id, user_id AS `user`, description AS `desc`, amount, spent_on AS `date` FROM expenses'
MAINT_SQL = ('SELECT id, rental_id AS rental, location AS loc, description AS `desc`, logged_on AS `date`, status, '
             'priority FROM maintenance')
INSPECTIONS_SQL = ('SELECT id, rental_id AS rental, scheduled_on AS `date`, scheduled_at AS `time`, purpose, note, '
                   'status, created_by AS `by` FROM inspections')
NOTES_SQL = ('SELECT id, to_role, to_tenant, title, body AS `text`, created_on AS `date`, is_read '
             'FROM notifications')
EMAILS_SQL = 'SELECT id, to_address AS `to`, subject, body, sent_on AS `date`, status FROM emails'


def latest(sql, n, args=()):
    """Last n rows, oldest first (the frontend reverses lists to show newest first)."""
    return q(f'SELECT * FROM ({sql} ORDER BY id DESC LIMIT {int(n)}) t ORDER BY id', args)


def shape_readings(rs):
    for x in rs:                                      # frontend expects '' for "not typed yet"
        x['curr'] = '' if x['curr'] is None else x['curr']
        x['wcurr'] = '' if x['wcurr'] is None else x['wcurr']
    return rs


def shape_notes(rs):
    for n in rs:
        n['to'] = n['to_tenant'] if n['to_tenant'] is not None else n['to_role']
        n['read'] = bool(n.pop('is_read'))
        del n['to_tenant'], n['to_role']
    return rs


def scoped(sql, ids):
    if not ids:
        return []
    return q(f"{sql} WHERE rental_id IN ({','.join(['%s'] * len(ids))}) ORDER BY id", tuple(ids))


def add(out, key, items):
    seen = {x['id'] for x in out[key]}
    out[key].extend(x for x in items if x['id'] not in seen)


def staff_data(out, me):
    owner = me['role'] == 'owner'
    out['users'] = q('SELECT id, username, role FROM users ORDER BY id') if owner else [me]   # never the hashes
    out['tenants'] = q(TENANTS_SQL + ' ORDER BY id')
    out['gone']['tenants'] = {r['id']: r['name'] for r in q('SELECT id, name FROM tenants WHERE deleted_at IS NOT NULL')}
    out['reservations'] = q(RESERVATIONS_SQL + ' ORDER BY id')
    out['rentals'] = q(RENTALS_SQL + ' ORDER BY id')
    out['payments'] = q(PAYMENTS_SQL + ' ORDER BY id')
    out['maint'] = q(MAINT_SQL + ' ORDER BY id')
    out['inspections'] = q(INSPECTIONS_SQL + ' ORDER BY id')
    out['readings'] = shape_readings(q(READING_SQL + ' ORDER BY id'))
    out['notes'] = shape_notes(latest(NOTES_SQL + ' WHERE to_role=%s', 200, (me['role'],)))
    out['emails'] = latest(EMAILS_SQL, 30)
    if owner:
        out['expenses'] = q(EXPENSES_SQL + ' ORDER BY id')


def tenant_data(out, me):
    mine = q(TENANTS_SQL + ' AND user_id=%s', (me['id'],))
    add(out, 'tenants', mine)
    add(out, 'users', [me])
    if not mine:
        return
    tid = mine[0]['id']
    rentals = q(RENTALS_SQL + ' WHERE tenant_id=%s ORDER BY id', (tid,))
    ids = [r['id'] for r in rentals]
    add(out, 'rentals', rentals)
    add(out, 'payments', scoped(PAYMENTS_SQL, ids))
    add(out, 'readings', shape_readings(scoped(READING_SQL, ids)))
    add(out, 'maint', scoped(MAINT_SQL, ids))
    add(out, 'notes', shape_notes(latest(NOTES_SQL + ' WHERE to_tenant=%s', 200, (tid,))))


@endpoint('/api/bootstrap', ['GET'])
def bootstrap():
    staff, tenant = session_user('staff'), session_user('tenant')
    out = {
        'me': {'staff': staff, 'tenant': tenant},
        'seq': 0, 'rc': 0,
        'gone': {'rooms': {r['id']: r['number'] for r in q('SELECT id, `number` FROM rooms WHERE deleted_at IS NOT NULL')},
                 'tenants': {}},
        'meterRate': setting('meter_rate'), 'waterRate': setting('water_rate'),
        'rooms': q(ROOMS_SQL + ' ORDER BY id'),
        'users': [], 'tenants': [], 'reservations': [], 'rentals': [], 'payments': [], 'expenses': [],
        'maint': [], 'notes': [], 'emails': [], 'inspections': [], 'readings': [],
    }
    if staff:
        staff_data(out, staff)
    if tenant:
        tenant_data(out, tenant)
    return out


@endpoint('/api/health', ['GET'])
def health():
    q1('SELECT 1')
    return {'status': 'up'}


# ===== [B6] LOGIN ROUTES ===========================================
@endpoint('/api/auth/login', ['POST'])
def login():
    d = body()
    portal = get_choice(d, 'portal', 'Portal', ('staff', 'tenant'))
    username = get_text(d, 'username', 'Login', 50)
    password = d.get('password') if isinstance(d.get('password'), str) else ''
    k_ip, k_user = f'login:{client_ip()}', f'login:{client_ip()}:{username.lower()}'
    LIMIT.check(k_ip, 30, 600)
    LIMIT.check(k_user, 5, 600)
    u = q1('SELECT id, username, password_hash, role FROM users WHERE username=%s', (username,))
    good = check_password_hash(u['password_hash'] if u else DUMMY_HASH, password)
    allowed = STAFF_ROLES if portal == 'staff' else ('tenant',)
    if not (u and good and u['role'] in allowed):
        LIMIT.hit(k_ip, 600)
        LIMIT.hit(k_user, 600)
        raise ApiError('Wrong login or password', 401)
    LIMIT.clear(k_user)
    session.permanent = True
    session[portal] = u['id']
    return {'message': 'Welcome, ' + u['username']}


@endpoint('/api/auth/logout', ['POST'])
def logout():
    session.pop(get_choice(body(), 'portal', 'Portal', ('staff', 'tenant')), None)
    return {}


# ===== [B7] ROOMS (owner + manager) ================================
def room_fields(d, room_id=0):
    number = get_text(d, 'number', 'Room number', 20)
    typ = get_choice(d, 'type', 'Type', TYPES)
    rate = get_num(d, 'rate', 'Monthly rate', maximum=1_000_000)
    if q1('SELECT id FROM rooms WHERE deleted_at IS NULL AND LOWER(`number`)=LOWER(%s) AND id<>%s', (number, room_id)):
        raise ApiError('That room name already exists', 409)
    return number, typ, rate


@endpoint('/api/rooms', ['POST'], 'staff')
def room_add():
    number, typ, rate = room_fields(body())
    ex("INSERT INTO rooms (`number`, type, rate, status) VALUES (%s,%s,%s,'Available')", (number, typ, rate))
    return {'message': 'Room added'}


@endpoint('/api/rooms/<int:rid>', ['PUT'], 'staff')
def room_edit(rid):
    if not q1('SELECT id FROM rooms WHERE id=%s AND deleted_at IS NULL FOR UPDATE', (rid,)):
        not_found('Room')
    number, typ, rate = room_fields(body(), rid)
    ex('UPDATE rooms SET `number`=%s, type=%s, rate=%s WHERE id=%s', (number, typ, rate, rid))   # old rentals keep their own rent
    return {'message': 'Room updated'}


@endpoint('/api/rooms/<int:rid>/toggle', ['POST'], 'staff')
def room_toggle(rid):
    r = q1('SELECT id, status FROM rooms WHERE id=%s AND deleted_at IS NULL FOR UPDATE', (rid,))
    if not r:
        not_found('Room')
    if r['status'] not in ('Available', 'Maintenance'):
        raise ApiError('Only an Available or Maintenance room can be changed.', 409)
    ex('UPDATE rooms SET status=%s WHERE id=%s', ('Maintenance' if r['status'] == 'Available' else 'Available', rid))
    return {}


@endpoint('/api/rooms/<int:rid>', ['DELETE'], 'staff')
def room_delete(rid):
    r = q1('SELECT id, status FROM rooms WHERE id=%s AND deleted_at IS NULL FOR UPDATE', (rid,))
    if not r:
        not_found('Room')
    if r['status'] != 'Available':
        raise ApiError('Only an Available room can be deleted', 409)
    ex('UPDATE rooms SET deleted_at=NOW() WHERE id=%s', (rid,))        # soft delete: old receipts still show the number
    return {'message': 'Room deleted'}


# ===== [B8] RESERVATIONS ===========================================
@endpoint('/api/reservations', ['POST'])                                # PUBLIC
def reservation_create():
    key = f'res:{client_ip()}'
    LIMIT.check(key, 5, 3600)
    d = body()
    name = get_text(d, 'name', 'Full name', 100)
    phone = get_text(d, 'phone', 'Phone number', 30)
    address = get_text(d, 'address', 'Address', 200)
    email = get_text(d, 'email', 'Gmail', 120).lower()
    if not EMAIL_RE.match(email):
        raise ApiError('Enter a valid email address.')
    if len(digits(phone)) < 7:
        raise ApiError('Enter a valid phone number.')
    move = get_date(d, 'move', 'Preferred move-in date', not_past=True)
    room = q1('SELECT id, `number`, status FROM rooms WHERE id=%s AND deleted_at IS NULL FOR UPDATE',
              (get_int(d.get('room'), 'Room'),))
    if not room or room['status'] != 'Available':
        raise ApiError('That room was just taken. Please pick another.', 409)
    open_n = q1("SELECT COUNT(*) AS n FROM reservations WHERE LOWER(email)=%s AND status IN ('Pending','Contacted')", (email,))['n']
    if open_n >= 2:
        raise ApiError('You already have open reservations. Please wait for the owner to contact you.', 409)
    ex('INSERT INTO reservations (name, phone, email, address, room_id, reserved_on, move_in, status) '
       "VALUES (%s,%s,%s,%s,%s,%s,%s,'Pending')", (name, phone, email, address, room['id'], today(), move))
    ex("UPDATE rooms SET status='Reserved' WHERE id=%s", (room['id'],))
    notify('owner', 'New reservation', f"{name} reserved Room {room['number']} (move-in {move.isoformat()}).")
    notify('manager', 'New reservation', f"{name} reserved Room {room['number']}. Please contact them.")
    LIMIT.hit(key)
    return {'message': 'Reservation sent'}


@endpoint('/api/reservations/lookup', ['POST'])                         # PUBLIC
def reservation_lookup():
    key = f'look:{client_ip()}'
    LIMIT.check(key, 20, 600)
    LIMIT.hit(key, 600)
    d = body()
    email = get_text(d, 'email', 'Gmail', 120).lower()
    phone = digits(get_text(d, 'phone', 'Phone number', 30))
    rs = q('SELECT id, phone, room_id AS room, reserved_on AS rdate, move_in AS `move`, status '
           'FROM reservations WHERE LOWER(email)=%s ORDER BY id', (email,))
    rows_ = [{k: v for k, v in r.items() if k != 'phone'} for r in rs if digits(r['phone']) == phone]
    return {'rows': rows_, 'message': 'Status updated'}                  # only the fields the status table shows


@endpoint('/api/reservations/<int:rid>/contact', ['POST'], 'staff')
def reservation_contact(rid):
    if not ex("UPDATE reservations SET status='Contacted' WHERE id=%s AND status='Pending'", (rid,), count=True):
        raise ApiError('Only a Pending reservation can be marked contacted.', 409)
    return {'message': 'Marked as contacted'}


@endpoint('/api/reservations/<int:rid>/cancel', ['POST'], 'staff')
def reservation_cancel(rid):
    s = q1('SELECT id, room_id, status FROM reservations WHERE id=%s FOR UPDATE', (rid,))
    if not s:
        not_found('Reservation')
    if s['status'] not in ('Pending', 'Contacted'):
        raise ApiError('This reservation can no longer be cancelled.', 409)
    ex("UPDATE reservations SET status='Cancelled' WHERE id=%s", (rid,))
    ex("UPDATE rooms SET status='Available' WHERE id=%s AND status='Reserved'", (s['room_id'],))
    return {}


@endpoint('/api/reservations/<int:rid>/confirm', ['POST'], 'staff')
def reservation_confirm(rid):
    """Payment received face to face -> creates login + tenant + rental + first payment."""
    d = body()
    amount = get_num(d, 'amount', 'Amount received')
    method = get_choice(d, 'method', 'Method', METHODS)
    username, password = get_username(d), get_password(d)
    s = q1('SELECT * FROM reservations WHERE id=%s FOR UPDATE', (rid,))
    if not s:
        not_found('Reservation')
    if s['status'] != 'Contacted':
        raise ApiError('Mark the reservation as contacted first.', 409)
    room = q1('SELECT id, rate FROM rooms WHERE id=%s FOR UPDATE', (s['room_id'],))
    if q1('SELECT id FROM users WHERE username=%s', (username,)):
        raise ApiError('That login is taken', 409)
    uid = ex("INSERT INTO users (username, password_hash, role) VALUES (%s,%s,'tenant')",
             (username, generate_password_hash(password)))
    tid = ex('INSERT INTO tenants (user_id, name, phone, email, address, joined) VALUES (%s,%s,%s,%s,%s,%s)',
             (uid, s['name'], s['phone'], s['email'], s['address'], today()))
    start = s['move_in']
    rental = ex("INSERT INTO rentals (tenant_id, room_id, start_date, rent, due_day, status) VALUES (%s,%s,%s,%s,%s,'Active')",
                (tid, room['id'], start, room['rate'], start.day))
    ex("UPDATE rooms SET status='Occupied' WHERE id=%s", (room['id'],))
    ex("UPDATE reservations SET status='Confirmed' WHERE id=%s", (rid,))
    pm = start.strftime('%Y-%m')
    pay(rental, amount, method, 'Advance' if pm > cur_month() else 'Rent due', pm, 'First payment (reservation)')
    return {'message': 'Payment confirmed. Tenant account created for ' + username}


# ===== [B9] TENANTS + STAFF ACCOUNTS (owner only) ==================
@endpoint('/api/users/<int:uid>/password', ['POST'], 'owner')
def tenant_password(uid):
    if not q1("SELECT id FROM users WHERE id=%s AND role='tenant'", (uid,)):
        not_found('Tenant account')
    ex('UPDATE users SET password_hash=%s WHERE id=%s', (generate_password_hash(get_password(body())), uid))
    return {'message': 'Password changed'}


@endpoint('/api/rentals/<int:rid>/end', ['POST'], 'owner')
def rental_end(rid):
    r = q1("SELECT id, room_id, status FROM rentals WHERE id=%s FOR UPDATE", (rid,))
    if not r:
        not_found('Rental')
    if r['status'] != 'Active':
        raise ApiError('This rental has already ended.', 409)
    ex("UPDATE rentals SET status='Ended', end_date=%s WHERE id=%s", (today(), rid))
    ex("UPDATE rooms SET status='Available' WHERE id=%s", (r['room_id'],))
    return {'message': 'Rental ended. The tenant can now be deleted.'}


@endpoint('/api/tenants/<int:tid>', ['DELETE'], 'owner')
def tenant_delete(tid):
    t = q1('SELECT id, user_id FROM tenants WHERE id=%s AND deleted_at IS NULL FOR UPDATE', (tid,))
    if not t:
        not_found('Tenant')
    if q1("SELECT id FROM rentals WHERE tenant_id=%s AND status='Active'", (tid,)):
        raise ApiError('End the rental first', 409)
    # keep the name so old receipts still read "Maria Santos"; erase the personal contact details
    ex("UPDATE tenants SET deleted_at=NOW(), phone='', email='', address='' WHERE id=%s", (tid,))
    ex('DELETE FROM notifications WHERE to_tenant=%s', (tid,))
    if t['user_id']:
        ex('DELETE FROM users WHERE id=%s', (t['user_id'],))
    return {'message': 'Tenant deleted'}


@endpoint('/api/managers', ['POST'], 'owner')
def manager_add():
    d = body()
    username, password = get_username(d), get_password(d)
    if q1('SELECT id FROM users WHERE username=%s', (username,)):
        raise ApiError('That login is taken', 409)
    ex("INSERT INTO users (username, password_hash, role) VALUES (%s,%s,'manager')", (username, generate_password_hash(password)))
    return {'message': 'Manager added'}


@endpoint('/api/managers/<int:uid>', ['DELETE'], 'owner')
def manager_delete(uid):
    if not ex("DELETE FROM users WHERE id=%s AND role='manager'", (uid,), count=True):
        not_found('Manager')
    return {'message': 'Manager removed'}


# ===== [B10] PAYMENTS + EXPENSES ===================================
@endpoint('/api/payments', ['POST'], 'staff')
def payment_create():
    d = body()
    r = active_rental(d)
    amount = get_num(d, 'amount', 'Amount')
    method = get_choice(d, 'method', 'Method', METHODS)
    kind = get_choice(d, 'kind', 'Payment note', KINDS)
    period = get_month(d, 'period', 'Rent for month')
    note = get_text(d, 'note', 'Note', 255, required=False)
    if q1("SELECT id FROM payments WHERE rental_id=%s AND status='Paid' AND kind<>'Utility' AND period=%s", (r['id'], period)):
        raise ApiError(f'Rent for {period} is already paid', 409)
    pay(r['id'], amount, method, kind, period, note)
    return {'message': 'Payment recorded with receipt' + ('. Owner notified.' if is_manager() else '')}


@endpoint('/api/payments/<int:pid>/receive', ['POST'], 'staff')
def payment_receive(pid):
    p = q1('SELECT id, rental_id, amount, receipt, status FROM payments WHERE id=%s FOR UPDATE', (pid,))
    if not p:
        not_found('Payment')
    if p['status'] != 'Pending':
        raise ApiError('This payment is already marked received.', 409)
    ex("UPDATE payments SET status='Paid', paid_on=%s, collected_by=%s WHERE id=%s", (today(), g.me['username'], pid))
    if is_manager():
        r = rental_info(p['rental_id'])
        notify('owner', 'Payment received by manager',
               f"{g.me['username']} marked {peso(p['amount'])} from {r['tenant_name']} as received ({p['receipt']}).")
    return {'message': 'Payment marked received'}


@endpoint('/api/expenses', ['POST'], 'owner')
def expense_add():
    d = body()
    ex('INSERT INTO expenses (user_id, description, amount, spent_on) VALUES (%s,%s,%s,%s)',
       (g.me['id'], get_text(d, 'desc', 'Description', 255), get_num(d, 'amount', 'Amount'), get_date(d, 'date', 'Date')))
    return {'message': 'Expense saved'}


# ===== [B11] ELECTRICITY + WATER BILLS =============================
@endpoint('/api/readings', ['PUT'], 'staff')
def reading_save():
    """Saves ONE typed meter field (prev | curr | wprev | wcurr)."""
    d = body()
    r = active_rental(d)
    m = get_month(d, 'month', 'Month')
    field = get_choice(d, 'field', 'Field', ('prev', 'curr', 'wprev', 'wcurr'))
    col = {'prev': 'prev_kwh', 'curr': 'curr_kwh', 'wprev': 'prev_water', 'wcurr': 'curr_water'}[field]
    raw = d.get('value')
    if raw in ('', None):
        val = None if field in ('curr', 'wcurr') else Decimal('0.00')
    else:
        val = get_num({'v': raw}, 'v', 'Reading', positive=False, maximum=10_000_000)
    x = q1(READING_SQL + ' WHERE rental_id=%s AND `month`=%s FOR UPDATE', (r['id'], m))
    if not x:
        ex('INSERT INTO meter_readings (rental_id, `month`, prev_kwh, prev_water, rate, water_rate) VALUES (%s,%s,%s,%s,%s,%s)',
           (r['id'], m, last_curr(r['id'], m, 'curr_kwh'), last_curr(r['id'], m, 'curr_water'),
            setting('meter_rate'), setting('water_rate')))
    elif x['status'] == 'Paid':
        raise ApiError('Already paid. Cannot edit.', 409)
    ex(f'UPDATE meter_readings SET {col}=%s WHERE rental_id=%s AND `month`=%s', (val, r['id'], m))     # col is from a fixed list above
    x = q1(READING_SQL + ' WHERE rental_id=%s AND `month`=%s', (r['id'], m))
    out = {'reading': {'id': x['id']}}
    if not bill_calc(r['rent'], x)['ok']:
        out['warning'] = 'A current reading is lower than the previous one'
    return out


@endpoint('/api/settings/rates', ['POST'], 'staff')
def rates_save():
    d = body()
    rate = get_num(d, 'rate', 'Electricity rate', maximum=10_000)
    wrate = get_num(d, 'wrate', 'Water rate', maximum=10_000)
    ex("UPDATE settings SET `value`=%s WHERE name='meter_rate'", (rate,))
    ex("UPDATE settings SET `value`=%s WHERE name='water_rate'", (wrate,))
    ex("UPDATE meter_readings SET rate=%s, water_rate=%s WHERE status<>'Paid'", (rate, wrate))
    return {'message': 'Rates updated for unpaid bills'}


def load_bill(d):
    r = active_rental(d)
    m = get_month(d, 'month', 'Month')
    x = q1(READING_SQL + ' WHERE rental_id=%s AND `month`=%s FOR UPDATE', (r['id'], m))
    if not x:
        raise ApiError('No bill for this month yet', 404)
    c = bill_calc(r['rent'], x)
    if not c['has'] or not c['ok']:
        raise ApiError('Enter valid readings first', 409)
    return r, m, x, c


@endpoint('/api/bills/send', ['POST'], 'staff')
def bill_send():
    r, m, _x, c = load_bill(body())
    msg = (f"Bill {m}: rent {peso(r['rent'])} + electricity {peso(c['elec'])} ({fmt(c['eu'])} kWh) "
           f"+ water {peso(c['water'])} ({fmt(c['wu'])} m³) = {peso(c['total'])} due.")
    notify(r['tenant_id'], 'New bill: ' + m, msg)
    send_mail(r['tenant_email'], f'Your bill for {m} - {config.HOUSE}', f"Hi {r['tenant_name']}, {msg}")
    return {'message': f"Bill sent to {r['tenant_name']} (portal + {r['tenant_email']}){mail_note()}"}


@endpoint('/api/bills/pay', ['POST'], 'staff')
def bill_pay():
    """Rent receipt (if that month is not yet paid) + one utility receipt for electricity + water."""
    r, m, x, c = load_bill(body())
    if x['status'] == 'Paid':
        raise ApiError('This bill is already marked paid.', 409)
    util = c['elec'] + c['water']
    rent_paid = q1("SELECT id FROM payments WHERE rental_id=%s AND status='Paid' AND kind<>'Utility' AND period=%s", (r['id'], m))
    if not rent_paid:
        pay(r['id'], r['rent'], 'Cash (face to face)', 'Advance' if m > cur_month() else 'Rent due', m, 'With utility bill')
    if util > 0:
        pay(r['id'], util, 'Cash (face to face)', 'Utility', None,
            f"Electricity {fmt(c['eu'])} kWh + water {fmt(c['wu'])} m³ ({m})")
    ex("UPDATE meter_readings SET status='Paid' WHERE id=%s", (x['id'],))
    return {'message': 'Marked paid. Receipts created' + ('. Owner notified.' if is_manager() else '')}


# ===== [B12] MAINTENANCE, INSPECTIONS, NOTIFICATIONS ===============
@endpoint('/api/maintenance/request', ['POST'], 'tenant')               # tenant portal
def maintenance_request():
    desc = get_text(body(), 'desc', 'Problem', 500)
    t = q1('SELECT id FROM tenants WHERE user_id=%s AND deleted_at IS NULL', (g.me['id'],))
    r = t and q1("SELECT id, room_id FROM rentals WHERE tenant_id=%s AND status='Active'", (t['id'],))
    if not r:
        raise ApiError('You need an active rental to send requests.', 409)
    ex("INSERT INTO maintenance (rental_id, description, logged_on, status, priority) VALUES (%s,%s,%s,'Open','Normal')",
       (r['id'], desc, today()))
    room = q1('SELECT `number` FROM rooms WHERE id=%s', (r['room_id'],))['number']
    for to in ('manager', 'owner'):
        notify(to, 'New repair request', f'Room {room}: {desc}')
    return {'message': 'Request sent'}


@endpoint('/api/maintenance/log', ['POST'], 'staff')                    # caretaker log
def maintenance_log():
    d = body()
    ex("INSERT INTO maintenance (location, description, logged_on, status, priority) VALUES (%s,%s,%s,'Open',%s)",
       (get_text(d, 'loc', 'Location', 100), get_text(d, 'desc', 'Description', 500), today(),
        get_choice(d, 'priority', 'Priority', PRIORITIES)))
    return {'message': 'Logged'}


@endpoint('/api/maintenance/<int:mid>/advance', ['POST'], 'staff')
def maintenance_advance(mid):
    m = q1('SELECT id, status FROM maintenance WHERE id=%s FOR UPDATE', (mid,))
    if not m:
        not_found('Request')
    ex('UPDATE maintenance SET status=%s WHERE id=%s',
       ({'Open': 'Done', 'In progress': 'Done', 'Done': 'Open'}[m['status']], mid))
    return {}


@endpoint('/api/inspections', ['POST'], 'staff')
def inspection_create():
    d = body()
    r = active_rental(d)
    on = get_date(d, 'date', 'Date', not_past=True)
    at = get_text(d, 'time', 'Time', 5)
    if not TIME_RE.match(at):
        raise ApiError('Time is not valid.')
    purpose = get_choice(d, 'purpose', 'Purpose', PURPOSES)
    note = get_text(d, 'note', 'Note', 200, required=False)
    ex("INSERT INTO inspections (rental_id, scheduled_on, scheduled_at, purpose, note, status, created_by) "
       "VALUES (%s,%s,%s,%s,%s,'Scheduled',%s)", (r['id'], on, at, purpose, note, g.me['username']))
    msg = f"Room {r['room_number']}: {purpose} on {on.isoformat()} at {at}." + (f' Note: {note}' if note else '')
    notify(r['tenant_id'], 'Room inspection scheduled', msg)
    send_mail(r['tenant_email'], f'Room inspection schedule - {config.HOUSE}', f"Hi {r['tenant_name']}, {msg}")
    return {'message': f"Inspection scheduled. Notice posted and email sent to {r['tenant_email']}{mail_note()}"}


@endpoint('/api/inspections/<int:iid>/<op>', ['POST'], 'staff')
def inspection_update(iid, op):
    if op not in ('done', 'cancel'):
        not_found('Action')
    i = q1('SELECT id, rental_id, scheduled_on, scheduled_at, status FROM inspections WHERE id=%s FOR UPDATE', (iid,))
    if not i:
        not_found('Inspection')
    if i['status'] != 'Scheduled':
        raise ApiError('This inspection is already closed.', 409)
    ex('UPDATE inspections SET status=%s WHERE id=%s', ('Done' if op == 'done' else 'Cancelled', iid))
    if op == 'cancel':
        r = rental_info(i['rental_id'])
        msg = f"Your room inspection on {i['scheduled_on'].isoformat()} at {i['scheduled_at']} was cancelled."
        notify(r['tenant_id'], 'Inspection cancelled', msg)
        send_mail(r['tenant_email'], f'Inspection cancelled - {config.HOUSE}', msg)
    return {}


@endpoint('/api/notifications/read-all', ['POST'])
def notifications_read_all():
    portal = get_choice(body(), 'portal', 'Portal', ('staff', 'tenant'))
    me = session_user(portal)
    if not me:
        raise ApiError('Please sign in again.', 401)
    if portal == 'staff':
        ex('UPDATE notifications SET is_read=1 WHERE to_role=%s', (me['role'],))
    else:
        t = q1('SELECT id FROM tenants WHERE user_id=%s AND deleted_at IS NULL', (me['id'],))
        if t:
            ex('UPDATE notifications SET is_read=1 WHERE to_tenant=%s', (t['id'],))
    return {}


# ===== [B13] FRONTEND FILES + SECURITY HEADERS + ERRORS ============
@app.get('/')
def index():
    return send_from_directory(app.static_folder, 'index.html')


@app.before_request
def guard_api():
    if not request.path.startswith('/api/') or request.method in ('GET', 'HEAD', 'OPTIONS'):
        return
    origin = request.headers.get('Origin')                              # block other websites posting to us
    if origin and urlparse(origin).netloc != request.host:
        raise ApiError('Blocked cross-site request.', 403)
    if not request.is_json:                                             # plain HTML forms from other sites can't send JSON
        raise ApiError('JSON body required.', 415)


@app.after_request
def add_headers(resp):
    resp.headers['X-Content-Type-Options'] = 'nosniff'
    resp.headers['X-Frame-Options'] = 'DENY'
    resp.headers['Referrer-Policy'] = 'same-origin'
    resp.headers['Content-Security-Policy'] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; "
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'")
    if request.path.startswith('/api/'):
        resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.errorhandler(ApiError)
def on_api_error(e):
    return jsonify({'ok': False, 'error': e.message}), e.status


@app.errorhandler(mysql.connector.IntegrityError)
def on_integrity(e):
    log.warning('Integrity error: %s', e)
    return jsonify({'ok': False, 'error': 'That record already exists or is still in use.'}), 409


@app.errorhandler(HTTPException)
def on_http(e):
    if request.path.startswith('/api/'):
        return jsonify({'ok': False, 'error': e.description}), e.code
    return e


@app.errorhandler(Exception)
def on_crash(e):
    log.exception('Unhandled error on %s %s', request.method, request.path)
    return jsonify({'ok': False, 'error': 'Server error. Please try again.'}), 500


if __name__ == '__main__':
    # Development only. For real use:  waitress-serve --listen=127.0.0.1:8000 app:app
    app.run(host='127.0.0.1', port=config.PORT, debug=False)
