"""Sampaguita Boardinghouse API (Flask + SQLite). Run: python app.py  -> http://127.0.0.1:5000"""
import logging, sqlite3
from datetime import date
from flask import Flask, jsonify, request, send_from_directory
from werkzeug.security import check_password_hash, generate_password_hash

import database as dbm
from billing import schedule
from validation import ValidationError, validate_state

FRONTEND = "../frontend"
app = Flask(__name__, static_folder=FRONTEND, static_url_path="")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("boardinghouse")


def con():
    c = dbm.connect(app.config.get("DB_FILE", dbm.DB_FILE))
    dbm.init(c)
    dbm.seed_users(c)
    return c


@app.errorhandler(ValidationError)
def bad_data(e):
    log.warning("validation failed: %s", e)
    return jsonify(error=str(e)), 400


@app.errorhandler(Exception)
def crash(e):
    log.exception("unhandled error")
    return jsonify(error="Server error"), 500


def public_users(c):
    return [{"id": r["id"], "username": r["username"], "role": r["role"]}
            for r in c.execute("SELECT id, username, role FROM users")]


@app.get("/")
def index():
    return send_from_directory(FRONTEND, "index.html")


@app.get("/api/bootstrap")
def bootstrap():
    c = con()
    state = dbm.load_state(c)           # None on first run -> frontend sends its demo seed
    return jsonify(state=state, users=public_users(c))


@app.put("/api/state")
def put_state():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise ValidationError("Body must be a JSON object")
    body.pop("users", None)             # passwords never live in the state document
    validate_state(body)
    c = con()
    dbm.save_state(c, body)
    return jsonify(ok=True)


@app.post("/api/login")
def login():
    d = request.get_json(silent=True) or {}
    portal = d.get("portal")            # 'staff' or 'tenant'
    row = con().execute("SELECT * FROM users WHERE username=?", (str(d.get("username", "")).strip(),)).fetchone()
    if not row or not check_password_hash(row["password_hash"], str(d.get("password", ""))):
        return jsonify(error="Wrong login or password"), 401
    allowed = ("owner", "manager") if portal == "staff" else ("tenant",)
    if row["role"] not in allowed:
        return jsonify(error="Wrong login or password"), 401
    return jsonify(id=row["id"], username=row["username"], role=row["role"])


@app.post("/api/users")
def create_user():
    d = request.get_json(silent=True) or {}
    username, password, role = str(d.get("username", "")).strip(), str(d.get("password", "")), d.get("role")
    if not username or len(password) < 6:
        raise ValidationError("Username required and password must be at least 6 characters")
    if role not in ("manager", "tenant"):
        raise ValidationError("Invalid role")
    c = con()
    try:
        cur = c.execute("INSERT INTO users(username, password_hash, role) VALUES(?,?,?)",
                        (username, generate_password_hash(password), role))
        c.commit()
    except sqlite3.IntegrityError:
        return jsonify(error="That login is taken"), 409
    return jsonify(id=cur.lastrowid, username=username, role=role), 201


@app.put("/api/users/<int:uid>/password")
def reset_password(uid):
    pw = str((request.get_json(silent=True) or {}).get("password", ""))
    if len(pw) < 6:
        raise ValidationError("Password must be at least 6 characters")
    c = con()
    if not c.execute("UPDATE users SET password_hash=? WHERE id=?", (generate_password_hash(pw), uid)).rowcount:
        return jsonify(error="User not found"), 404
    c.commit()
    return jsonify(ok=True)


@app.delete("/api/users/<int:uid>")
def delete_user(uid):
    c = con()
    c.execute("DELETE FROM users WHERE id=? AND role!='owner'", (uid,))
    c.commit()
    return jsonify(ok=True)


@app.get("/api/dues")
def dues():
    """Server-computed due status for every active rental (uses billing.schedule)."""
    state = dbm.load_state(con()) or {"rentals": [], "payments": []}
    out = [{"rental": r["id"], **schedule(r, state["payments"], date.today())}
           for r in state["rentals"] if r["status"] == "Active"]
    return jsonify(out)


if __name__ == "__main__":
    app.run(debug=True)
