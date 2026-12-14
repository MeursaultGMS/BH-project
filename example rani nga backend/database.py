"""SQLite storage. users = real table (hashed passwords). Everything else = one JSON document per table name."""
import json, sqlite3
from werkzeug.security import generate_password_hash

DB_FILE = "boardinghouse.db"


def connect(path=DB_FILE):
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    return con


def init(con):
    con.executescript("""
    CREATE TABLE IF NOT EXISTS users(
        id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','manager','tenant')));
    CREATE TABLE IF NOT EXISTS state(name TEXT PRIMARY KEY, body TEXT NOT NULL);
    """)
    con.commit()


def seed_users(con):
    if con.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
        return
    for i, (u, p, r) in enumerate([("owner", "owner123", "owner"), ("manager", "manager123", "manager"),
                                   ("maria", "tenant123", "tenant"), ("jun", "tenant123", "tenant")], 1):
        con.execute("INSERT INTO users VALUES(?,?,?,?)", (i, u, generate_password_hash(p), r))
    con.commit()


def load_state(con):
    row = con.execute("SELECT body FROM state WHERE name='db'").fetchone()
    return json.loads(row["body"]) if row else None


def save_state(con, db):
    con.execute("INSERT INTO state(name, body) VALUES('db', ?) ON CONFLICT(name) DO UPDATE SET body=excluded.body",
                (json.dumps(db),))
    con.commit()
