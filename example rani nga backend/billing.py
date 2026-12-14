"""Pure business rules (no Flask, no DB) so they are easy to test and trace.
Ports of app.js: dueDate [S6.2], sched [S6.4], billCalc [S6.8b]."""
from calendar import monthrange
from datetime import date


def days_in_month(month: str) -> int:
    y, m = int(month[:4]), int(month[5:7])
    return monthrange(y, m)[1]


def add_months(month: str, n: int) -> str:
    y, m = int(month[:4]), int(month[5:7])
    idx = y * 12 + (m - 1) + n
    return f"{idx // 12:04d}-{idx % 12 + 1:02d}"


def due_date(rental: dict, month: str) -> str:
    """Due date for a month. Short months clamp the due day (31 -> 28)."""
    day = rental.get("dueDay") or int(rental["start"][8:10])
    return f"{month}-{min(day, days_in_month(month)):02d}"


def schedule(rental: dict, payments: list, today: date) -> dict:
    """Next unpaid month, due date and status for one rental."""
    cur = today.strftime("%Y-%m")
    paid = {p.get("period") or p["date"][:7] for p in payments
            if p["rental"] == rental["id"] and p["status"] == "Paid" and p.get("kind") != "Utility"}
    month = max(cur, rental["start"][:7])
    for _ in range(60):
        if month not in paid:
            break
        month = add_months(month, 1)
    due = due_date(rental, month)
    diff = (date.fromisoformat(due) - today).days
    if cur in paid and month > cur:
        status = "Advance paid"
    elif diff < 0:
        status = "Overdue"
    elif diff <= 5:
        status = "Due soon"
    else:
        status = "Upcoming"
    return {"month": month, "due": due, "diff": diff, "status": status,
            "advance": sum(1 for m in paid if m > cur)}


def bill(rent: float, reading: dict, e_rate: float, w_rate: float) -> dict:
    """rent + electricity (kWh) + water (m3). Raises ValueError on a lower current reading."""
    def usage(prev, curr):
        if curr in ("", None):
            return 0.0
        u = float(curr) - float(prev)
        if u < 0:
            raise ValueError("current reading is lower than previous reading")
        return u
    eu = usage(reading["prev"], reading["curr"])
    wu = usage(reading["wprev"], reading["wcurr"])
    elec, water = eu * e_rate, wu * w_rate
    return {"eu": eu, "wu": wu, "elec": elec, "water": water, "total": rent + elec + water}
