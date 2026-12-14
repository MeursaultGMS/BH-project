import os, tempfile, unittest
from datetime import date
import app as server
from billing import add_months, bill, due_date, schedule
from validation import ValidationError, validate_state


class Billing(unittest.TestCase):
    def test_due_date_clamps_short_month(self):
        self.assertEqual(due_date({"dueDay": 31, "start": "2026-01-31"}, "2026-02"), "2026-02-28")

    def test_add_months_year_rollover(self):
        self.assertEqual(add_months("2026-11", 3), "2027-02")

    def test_bill_total(self):
        r = {"prev": 100, "curr": 110, "wprev": 5, "wcurr": 7}
        self.assertEqual(bill(2500, r, 13, 30)["total"], 2500 + 130 + 60)

    def test_lower_reading_rejected(self):
        with self.assertRaises(ValueError):
            bill(2500, {"prev": 100, "curr": 90, "wprev": 0, "wcurr": 0}, 13, 30)

    def test_schedule_overdue_and_advance(self):
        rent = {"id": 1, "dueDay": 5, "start": "2026-06-01"}
        self.assertEqual(schedule(rent, [], date(2026, 12, 12))["status"], "Overdue")
        pay = [{"rental": 1, "status": "Paid", "period": "2026-12", "date": "2026-12-01", "kind": "Rent due"}]
        self.assertEqual(schedule(rent, pay, date(2026, 12, 12))["status"], "Advance paid")


class Api(unittest.TestCase):
    def setUp(self):
        self.f = tempfile.NamedTemporaryFile(delete=False, suffix=".db")
        self.f.close()
        server.app.config.update(TESTING=True, DB_FILE=self.f.name)
        self.c = server.app.test_client()

    def tearDown(self):
        os.unlink(self.f.name)

    def test_login_ok_and_wrong_portal(self):
        self.assertEqual(self.c.post("/api/login", json={"username": "owner", "password": "owner123", "portal": "staff"}).status_code, 200)
        self.assertEqual(self.c.post("/api/login", json={"username": "owner", "password": "owner123", "portal": "tenant"}).status_code, 401)
        self.assertEqual(self.c.post("/api/login", json={"username": "owner", "password": "bad", "portal": "staff"}).status_code, 401)

    def test_duplicate_username(self):
        self.assertEqual(self.c.post("/api/users", json={"username": "owner", "password": "abcdef", "role": "manager"}).status_code, 409)

    def test_double_payment_rejected(self):
        p = {"rental": 1, "amount": 2500, "status": "Paid", "kind": "Rent due", "period": "2026-12", "date": "2026-12-01", "receipt": "R-1"}
        state = {"rooms": [], "payments": [p, dict(p, receipt="R-2")], "rentals": [], "readings": [], "tenants": [], "meterRate": 13, "waterRate": 30}
        with self.assertRaises(ValidationError):
            validate_state(state)
        self.assertEqual(self.c.put("/api/state", json=state).status_code, 400)


if __name__ == "__main__":
    unittest.main()
