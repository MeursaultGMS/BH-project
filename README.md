# Sampaguita Boardinghouse – Python backend
 
## Setup (clean environment)
```
python -m venv .venv
.venv\Scripts\activate        # Windows   (Mac/Linux: source .venv/bin/activate)
pip install -r requirements.txt
cd backend
python -m unittest test_backend -v   # 8 tests should pass
python app.py                        # open http://127.0.0.1:5000
```
Folder layout: put `index.html, style.css, app.js, logo.png, single.png ...` in `frontend/`.
Demo logins: owner/owner123, manager/manager123, maria/tenant123.
 
## Files (trace map)
| File | Job | Rubric area |
|------|-----|-------------|
| backend/app.py | Flask routes, error handlers, logging | Functionality, errors |
| backend/billing.py | due dates, payment schedule, bill = rent + kWh + m³ | Code quality, tracing |
| backend/validation.py | rejects double payment, bad readings, duplicate rooms, bad email | Data handling |
| backend/database.py | SQLite: `users` table (hashed passwords) + state document | Data structures |
| backend/test_backend.py | 8 unit/API tests | Debugging, confidence |
 
## API
POST /api/login · POST /api/users · PUT /api/users/<id>/password · DELETE /api/users/<id>
GET /api/bootstrap · PUT /api/state (validated) · GET /api/dues
 
## Connecting app.js (4 small edits, search the labels)
1. **[S2.8] save** – send data to Python:
```js
const save = () => { const {users, ...rest} = db;
  fetch('/api/state', {method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(rest)})
    .then(r => r.ok ? null : r.json().then(e => toast(e.error))).catch(() => toast('Server offline')) };
```
2. **[S14.1] boot** – load from Python (seed once if empty):
```js
const boot = await (await fetch('/api/bootstrap')).json();
if (boot.state) { db = boot.state; db.users = boot.users } else { db = await seed(); save() }
```
3. **[S13.4] login** – replace the `sha()` lookup with
`const r = await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:d.username,password:d.password,portal:st?'staff':'tenant'})}); if(!r.ok){toast('Wrong login or password');return} const u = await r.json();`
4. **f-confirm / f-mgr / f-pw** – call `POST /api/users` or `PUT /api/users/<id>/password` instead of `sha()`, and use the returned id for the user.
 
## Defense notes
- Why SQLite: zero setup, real file, runs in a fresh venv.
- Why `billing.py` is separate: pure functions, easy to trace and test.
- Limits: emails are a demo outbox (not sent); state is saved as one validated document.
 