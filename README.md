 ##
 ```
  app.py            the server: every API route + business rules 
  database.py       MySQL connection mysql-connector-python
  config.py         reads settings from .env
  schema.sql        all tables
  init_db.py        creates tables + owner account (+ optional demo data)
  public/           FRONTEND goes here: index.html, app.js, style.css, api.js,
  logo.png, single.png, studiotype.png, bedspacer.png
```
## step 1.
```
  pip install Flask>=3.0,
  <4mysql-connector-python>=8.4
  python-dotenv>=1.0
  tzdata>=2024.1
  waitress>=3.0
```
## step 2.
  Create the MySQL user + database (once)
  In the MySQL console / phpMyAdmin "SQL" tab:
```sql
CREATE DATABASE project CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'root'@'localhost' IDENTIFIED BY 'a-random-password';
GRANT ALL PRIVILEGES ON project.* TO 'root'@'localhost';
```
## step 3. create account

python init_db.py #ask for the owner login and password

## step 4

```
python app.py
```

## step 3. create account
```
```
## API (all JSON, cookie session)
| Who | Route |
|---|---|
| public | `GET /api/bootstrap`, `POST /api/reservations`, `POST /api/reservations/lookup`, `POST /api/auth/login`, `POST /api/auth/logout` |
| tenant | `POST /api/maintenance/request` |
| owner + manager | `POST /api/rooms`, `PUT/DELETE /api/rooms/<id>`, `POST /api/rooms/<id>/toggle`, `POST /api/reservations/<id>/contact｜cancel｜confirm`, `POST /api/payments`, `POST /api/payments/<id>/receive`, `PUT /api/readings`, `POST /api/settings/rates`, `POST /api/bills/send｜pay`, `POST /api/maintenance/log`, `POST /api/maintenance/<id>/advance`, `POST /api/inspections`, `POST /api/inspections/<id>/done｜cancel`, `POST /api/notifications/read-all` |
| owner only | `POST /api/users/<id>/password`, `POST /api/rentals/<id>/end`, `DELETE /api/tenants/<id>`, `POST /api/expenses`, `POST /api/managers`, `DELETE /api/managers/<id>` |
```
```
## Differences from the old demo you should know about
* Roles are stored lowercase: `owner`, `manager`, `tenant` (the old seed used `Admin`/`Manager`/`Tenant`, which app.js's checks never matched).
* Logins are case-insensitive.
