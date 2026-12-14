"""Server-side validation of the whole saved state. Raises ValidationError with a clear message."""
import re
from billing import bill


class ValidationError(Exception):
    pass


def validate_state(db: dict) -> None:
    try:
        rooms = db["rooms"]
        numbers = [str(r["number"]).strip().lower() for r in rooms]
        if len(numbers) != len(set(numbers)):
            raise ValidationError("Duplicate room number")
        for r in rooms:
            if float(r["rate"]) < 0:
                raise ValidationError(f"Room {r['number']}: negative rate")
            if r["type"] not in ("Single", "Studio", "Bedspace"):
                raise ValidationError(f"Room {r['number']}: invalid type")

        seen = set()
        for p in db["payments"]:
            if float(p["amount"]) <= 0:
                raise ValidationError(f"Payment {p['receipt']}: amount must be positive")
            if p["status"] == "Paid" and p.get("kind") != "Utility":
                key = (p["rental"], p.get("period") or p["date"][:7])
                if key in seen:
                    raise ValidationError(f"Rent for {key[1]} is already paid")
                seen.add(key)

        rentals = {r["id"]: r for r in db["rentals"]}
        for x in db["readings"]:
            rental = rentals.get(x["rental"])
            if rental is None:
                raise ValidationError("Reading belongs to an unknown rental")
            bill(rental["rent"], x, x.get("rate", db["meterRate"]), x.get("wrate", db["waterRate"]))

        for t in db["tenants"]:
            if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", t["email"]):
                raise ValidationError(f"Invalid email for {t['name']}")
    except KeyError as e:
        raise ValidationError(f"Missing field: {e}")
    except (TypeError, ValueError) as e:
        if isinstance(e, ValidationError):
            raise
        raise ValidationError(f"Bad data: {e}")
