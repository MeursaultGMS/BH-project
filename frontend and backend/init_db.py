"""
Creates the database tables and the first OWNER account.

    python init_db.py            create tables + owner (asks for a login and password)
    python init_db.py --demo     ...and also load sample rooms/tenants/payments (for testing only)

Safe to run again: it never deletes or overwrites anything.
"""
import argparse
import getpass
import os
import re
import secrets
import sys
from datetime import date

import mysql.connector
from werkzeug.security import generate_password_hash

import config
import database


def create_database_if_possible():
    if not re.fullmatch(r'\w+', config.DB_NAME):
        sys.exit('DB_NAME may only contain letters, numbers and underscore.')
    try:
        cx = database.connect(use_database=False)
        with database.cursor(cx) as c:
            c.execute(f'CREATE DATABASE IF NOT EXISTS `{config.DB_NAME}` '
                      'CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
        cx.close()
    except mysql.connector.Error:
        pass        # no CREATE privilege is fine if the database already exists; the next step tells us if not


def run_schema(cx):
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'schema.sql')
    with open(path, encoding='utf-8') as f:
        sql = '\n'.join(line for line in f.read().splitlines() if not line.strip().startswith('--'))
    with database.cursor(cx) as c:
        for stmt in sql.split(';'):
            if stmt.strip():
                c.execute(stmt)
    cx.commit()
    print('Tables are ready.')


def ask_password():
    while True:
        p1 = getpass.getpass('Owner password (8+ characters): ')
        if len(p1) < 8:
            print('Too short.')
        elif p1 != getpass.getpass('Repeat password: '):
            print('They do not match.')
        else:
            return p1


def ensure_owner(cx):
    with database.cursor(cx) as c:
        c.execute("SELECT username FROM users WHERE role='owner' LIMIT 1")
        row = c.fetchone()
        if row:
            print(f"Owner account already exists ('{row['username']}'), skipped.")
            return
        username = os.getenv('OWNER_USERNAME') or input('Owner login [owner]: ').strip() or 'owner'
        if not re.fullmatch(r'[A-Za-z0-9_.-]{3,50}', username):
            sys.exit('Login must be 3-50 characters: letters, numbers, dot, dash, underscore.')
        password = os.getenv('OWNER_PASSWORD') or ask_password()
        if len(password) < 8:
            sys.exit('Password must be at least 8 characters.')
        c.execute("INSERT INTO users (username, password_hash, role) VALUES (%s,%s,'owner')",
                  (username, generate_password_hash(password)))
    cx.commit()
    print(f"Owner account '{username}' created.")


# ---------------------------------------------------------------------------------- demo data
def month_start(d, n):
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    return date(y, m + 1, 1)


def load_demo(cx):
    with database.cursor(cx) as c:
        c.execute('SELECT COUNT(*) AS n FROM rooms')
        if c.fetchone()['n']:
            print('Rooms already exist, demo data skipped.')
            return
        today = date.today()
        pw = {k: secrets.token_urlsafe(9) for k in ('manager', 'maria', 'ben')}

        def user(name, role):
            c.execute('INSERT INTO users (username, password_hash, role) VALUES (%s,%s,%s)',
                      (name, generate_password_hash(pw[name]), role))
            return c.lastrowid

        def tenant(uid, name, phone, email, address, joined):
            c.execute('INSERT INTO tenants (user_id, name, phone, email, address, joined) VALUES (%s,%s,%s,%s,%s,%s)',
                      (uid, name, phone, email, address, joined))
            return c.lastrowid

        rooms = {}
        for num, typ, rate, status in [('101', 'Single', 2500, 'Occupied'), ('102', 'Single', 2500, 'Occupied'),
                                       ('103', 'Studio', 4000, 'Available'), ('104', 'Studio', 4000, 'Reserved'),
                                       ('105', 'Bedspace', 1500, 'Available'), ('201', 'Studio', 4000, 'Maintenance'),
                                       ('106', 'Single', 2500, 'Available')]:
            c.execute('INSERT INTO rooms (`number`, type, rate, status) VALUES (%s,%s,%s,%s)', (num, typ, rate, status))
            rooms[num] = c.lastrowid

        user('manager', 'manager')
        t1 = tenant(user('maria', 'tenant'), 'Maria Santos', '0917 000 0001', 'maria.santos@example.com',
                    'Purok 3, Sample Barangay', month_start(today, -3))
        t2 = tenant(user('ben', 'tenant'), 'Ben Reyes', '0917 000 0002', 'ben.reyes@example.com',
                    'Purok 1, Sample Barangay', month_start(today, -2))

        def rental(t, room, start, due):
            c.execute("INSERT INTO rentals (tenant_id, room_id, start_date, rent, due_day, status) VALUES (%s,%s,%s,2500,%s,'Active')",
                      (t, room, start, due))
            return c.lastrowid

        r1 = rental(t1, rooms['101'], month_start(today, -3).replace(day=5), 5)
        r2 = rental(t2, rooms['102'], month_start(today, -2).replace(day=15), 15)

        def payment(rid, when, status='Paid', method='Cash (face to face)'):
            c.execute("UPDATE counters SET `value` = LAST_INSERT_ID(`value` + 1) WHERE name='receipt'")
            c.execute('SELECT LAST_INSERT_ID() AS n')
            receipt = 'R-%04d' % c.fetchone()['n']
            c.execute("INSERT INTO payments (rental_id, amount, paid_on, method, status, receipt, kind, period, collected_by) "
                      "VALUES (%s,2500,%s,%s,%s,%s,'Rent due',%s,'owner')",
                      (rid, when, method, status, receipt, when.strftime('%Y-%m')))

        for n in (-3, -2, -1):
            payment(r1, month_start(today, n).replace(day=5))
        for n in (-2, -1):
            payment(r2, month_start(today, n).replace(day=15))
        payment(r2, today, 'Pending', 'GCash')

        cm = today.strftime('%Y-%m')
        for rid, p, cu, wp, wc in ((r1, 1208, 1518, 40, 46), (r2, 2110, 2235, 55, 60)):
            c.execute('INSERT INTO meter_readings (rental_id, `month`, prev_kwh, curr_kwh, prev_water, curr_water, rate, water_rate) '
                      'VALUES (%s,%s,%s,%s,%s,%s,13,30)', (rid, cm, p, cu, wp, wc))

        c.execute('SELECT id FROM users WHERE role=%s LIMIT 1', ('owner',))
        owner = c.fetchone()['id']
        for desc, amt, back in (('Electricity bill', 3200, 0), ('Water bill', 900, 0), ('Electricity bill', 3000, -1)):
            c.execute('INSERT INTO expenses (user_id, description, amount, spent_on) VALUES (%s,%s,%s,%s)',
                      (owner, desc, amt, month_start(today, back).replace(day=12)))

        c.execute("INSERT INTO maintenance (rental_id, description, logged_on, status, priority) VALUES (%s,'Ceiling fan stopped working',%s,'Open','Normal')", (r2, today))
        c.execute("INSERT INTO maintenance (location, description, logged_on, status, priority) VALUES ('Ground Pantry','Refill 5-gallon drinking water containers (4x)',%s,'Done','Normal')", (today,))
        c.execute("INSERT INTO maintenance (location, description, logged_on, status, priority) VALUES ('Room 203 (Vacant)','Repaint window sill and test digital sub-meter display',%s,'Open','Urgent')", (today,))
        c.execute("INSERT INTO reservations (name, phone, email, address, room_id, reserved_on, move_in, status) "
                  "VALUES ('Ana Lim','0917 000 0003','ana.lim@example.com','Purok 5, Sample Barangay',%s,%s,%s,'Pending')",
                  (rooms['104'], today, month_start(today, 1).replace(day=15)))
        c.execute("INSERT INTO notifications (to_role, title, body, created_on) VALUES ('owner','Welcome','New reservations and payments collected by the manager appear here.',%s)", (today,))
    cx.commit()
    print('\nDemo data loaded. DEMO LOGINS (shown once, delete these accounts before going live):')
    for name, pass_ in pw.items():
        print(f'   {name:8} {pass_}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--demo', action='store_true', help='also load sample data (testing only)')
    args = ap.parse_args()
    create_database_if_possible()
    try:
        cx = database.connect()
    except mysql.connector.Error as e:
        sys.exit(f'Cannot connect to MySQL: {e}\nCheck DB_HOST / DB_USER / DB_PASSWORD / DB_NAME in your .env file.')
    try:
        run_schema(cx)
        ensure_owner(cx)
        if args.demo:
            load_demo(cx)
    finally:
        cx.close()
    print('\nDone. Start the server with:  python app.py')
