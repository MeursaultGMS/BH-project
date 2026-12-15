from flask import Flask, jsonify, request
from flask_cors import CORS
import mysql.connector
from mysql.connector import Error

app = Flask(__name__)
CORS(app)

def db():
    return mysql.connector.connect(
        host="localhost", user="root", password="", database="sampaguita_bh")

@app.get("/api/rooms")
def rooms():
    try:
        con = db(); cur = con.cursor(dictionary=True)
        cur.execute("SELECT * FROM rooms WHERE status = 'Available'")
        return jsonify(cur.fetchall())
    except Error as e:
        return jsonify(error=str(e)), 500
    finally:
        cur.close(); con.close()

@app.post("/api/reservations")
def reserve():
    d = request.get_json(silent=True) or {}
    if not d.get("name", "").strip() or not d.get("room_id"):
        return jsonify(error="Name and room are required"), 400
    try:
        con = db(); cur = con.cursor()
        cur.execute("SELECT status FROM rooms WHERE id=%s FOR UPDATE", (d["room_id"],))
        row = cur.fetchone()
        if not row or row[0] != "Available":
            return jsonify(error="Room is no longer available"), 409
        cur.execute("""INSERT INTO reservations (name, phone, email, address, room_id, move_in)
                       VALUES (%s,%s,%s,%s,%s,%s)""",
                    (d["name"].strip(), d["phone"], d["email"], d["address"], d["room_id"], d["move"]))
        cur.execute("UPDATE rooms SET status='Reserved' WHERE id=%s", (d["room_id"],))
        con.commit()
        return jsonify(ok=True), 201
    except Error as e:
        con.rollback()
        return jsonify(error=str(e)), 500
    finally:
        cur.close(); con.close()

if __name__ == "__main__":
    app.run(debug=True)