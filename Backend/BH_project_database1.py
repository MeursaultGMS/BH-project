import json
import os
import sqlite3
from flask import Flask, jsonify, request, send_from_directory
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

app = Flask(__name__, static_folder=".")
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_FILE = os.path.join(BASE_DIR, "boardinghouse.db")
EXCEL_PATH = os.path.join(BASE_DIR, "boardinghouse_data.xlsx")


def get_db():
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS web_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                data TEXT NOT NULL
            )
        """)


@app.route("/")
def home():
    return send_from_directory(".", "draft.html")


@app.route("/api/state", methods=["GET"])
def get_state():
    with get_db() as conn:
        row = conn.execute("SELECT data FROM web_state WHERE id = 1").fetchone()
        if row:
            return jsonify(json.loads(row["data"]))
        return jsonify(None)


@app.route("/api/state", methods=["POST"])
def save_state():
    payload = request.get_json(force=True)
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO web_state (id, data) VALUES (1, ?)
            ON CONFLICT(id) DO UPDATE SET data = excluded.data
            """,
            (json.dumps(payload),),
        )
    return jsonify({"ok": True})


@app.route("/api/export-excel", methods=["GET"])
def export_excel():
    with get_db() as conn:
        row = conn.execute("SELECT data FROM web_state WHERE id = 1").fetchone()
        if not row:
            return "No saved website data yet. Log in and make a change first.", 404
        db = json.loads(row["data"])

    wb = Workbook()
    wb.remove(wb.active)

    tenants = {t.get("id"): t.get("name", "Unknown") for t in db.get("tenants", [])}
    rooms = {r.get("id"): r.get("number", "?") for r in db.get("rooms", [])}
    rentals = {r.get("id"): r for r in db.get("rentals", [])}

    # Build Monthly Report rows (newest month first, matching Overview)
    income_by_month = {}
    for p in db.get("payments", []):
        if str(p.get("status", "")).lower() == "paid":
            m = str(p.get("date", ""))[:7]
            if m:
                income_by_month[m] = income_by_month.get(m, 0) + float(p.get("amount") or 0)

    expenses_by_month = {}
    for e in db.get("expenses", []):
        m = str(e.get("date", ""))[:7]
        if m:
            expenses_by_month[m] = expenses_by_month.get(m, 0) + float(e.get("amount") or 0)

    default_months = ["2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07"]
    all_months = sorted(
        set(default_months) | set(income_by_month.keys()) | set(expenses_by_month.keys()),
        reverse=True,
    )

    monthly_rows = []
    for m in all_months:
        inc = income_by_month.get(m, 0)
        exp = expenses_by_month.get(m, 0)
        net = inc - exp
        monthly_rows.append([m, inc, exp, net])

    sheets = {
        "Monthly Report": (
            ["Month", "Income", "Expenses", "Net"],
            monthly_rows,
        ),
        "Rooms": (
            ["ID", "Room", "Type", "Monthly Rate", "Status"],
            [
                [
                    r.get("id", ""),
                    r.get("number", ""),
                    r.get("type", ""),
                    r.get("rate", ""),
                    r.get("status", ""),
                ]
                for r in db.get("rooms", [])
            ],
        ),
        "Tenants": (
            ["ID", "Name", "Phone", "Address", "Registered"],
            [
                [
                    t.get("id", ""),
                    t.get("name", ""),
                    t.get("phone", ""),
                    t.get("address", ""),
                    t.get("date", ""),
                ]
                for t in db.get("tenants", [])
            ],
        ),
        "Rentals": (
            ["ID", "Tenant", "Room", "Start", "End", "Monthly Rent", "Status"],
            [
                [
                    r.get("id", ""),
                    tenants.get(r.get("tenant"), "Unknown"),
                    rooms.get(r.get("room"), "?"),
                    r.get("start", ""),
                    r.get("end", ""),
                    r.get("rent", ""),
                    r.get("status", ""),
                ]
                for r in db.get("rentals", [])
            ],
        ),
        "Payments": (
            ["ID", "Tenant", "Room", "Amount", "Date", "Method", "Status"],
            [
                [
                    p.get("id", ""),
                    tenants.get(rentals.get(p.get("rental"), {}).get("tenant"), "Unknown"),
                    rooms.get(rentals.get(p.get("rental"), {}).get("room"), "?"),
                    p.get("amount", ""),
                    p.get("date", ""),
                    p.get("method", ""),
                    p.get("status", ""),
                ]
                for p in db.get("payments", [])
            ],
        ),
        "Expenses": (
            ["ID", "Description", "Amount", "Date"],
            [
                [
                    e.get("id", ""),
                    e.get("desc", ""),
                    e.get("amount", ""),
                    e.get("date", ""),
                ]
                for e in db.get("expenses", [])
            ],
        ),
        "Reservations": (
            ["ID", "Tenant", "Room", "Reserved On", "Move-in", "Status"],
            [
                [
                    s.get("id", ""),
                    tenants.get(s.get("tenant"), "Unknown"),
                    rooms.get(s.get("room"), "?"),
                    s.get("rdate", ""),
                    s.get("move", ""),
                    s.get("status", ""),
                ]
                for s in db.get("reservations", [])
            ],
        ),
        "Maintenance": (
            ["ID", "Tenant", "Room", "Problem", "Date", "Status"],
            [
                [
                    m.get("id", ""),
                    tenants.get(rentals.get(m.get("rental"), {}).get("tenant"), "Unknown"),
                    rooms.get(rentals.get(m.get("rental"), {}).get("room"), "?"),
                    m.get("desc", ""),
                    m.get("date", ""),
                    m.get("status", ""),
                ]
                for m in db.get("maint", [])
            ],
        ),
        "Users": (
            ["ID", "Username", "Name", "Role", "Tenant ID"],
            [
                [
                    u.get("id", ""),
                    u.get("username", ""),
                    u.get("name", ""),
                    u.get("role", ""),
                    u.get("tenantId", ""),
                ]
                for u in db.get("users", [])
            ],
        ),
    }

    header_fill = PatternFill(start_color="1B2733", end_color="1B2733", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    for title, (headers, rows) in sheets.items():
        ws = wb.create_sheet(title=title)
        ws.append(headers)
        for cell in ws[1]:
            cell.fill = header_fill
            cell.font = header_font
        for row_data in rows:
            ws.append(row_data)

        for col in ws.columns:
            max_len = max((len(str(cell.value or "")) for cell in col), default=10)
            ws.column_dimensions[col[0].column_letter].width = max_len + 4

    wb.save(EXCEL_PATH)

    html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Excel Exported</title>
  <style>
    body {{
      font-family: system-ui, -apple-system, sans-serif;
      background: #0f1720;
      color: #e6edf3;
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100vh;
      margin: 0;
    }}
    .card {{
      background: #16202c;
      border: 1px solid #263545;
      border-radius: 12px;
      padding: 28px 32px;
      max-width: 480px;
      text-align: center;
    }}
    .path {{
      background: #0f1720;
      padding: 8px 12px;
      border-radius: 8px;
      font-size: 13px;
      word-break: break-all;
      margin: 14px 0 22px;
      color: #9fb3c8;
    }}
    a.btn {{
      display: inline-block;
      background: #58b89c;
      color: #081218;
      text-decoration: none;
      font-weight: 600;
      padding: 10px 18px;
      border-radius: 8px;
    }}
  </style>
</head>
<body>
  <div class="card">
    <h2>Excel File Updated</h2>
    <p>Your latest boardinghouse data and monthly report have been saved.</p>
    <div class="path">{EXCEL_PATH}</div>
    <a class="btn" href="/#overview">Back to Overview</a>
  </div>
</body>
</html>"""
    return html


if __name__ == "__main__":
    init_db()
    app.run(debug=True, port=5000)