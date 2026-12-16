"""MySQL connection helpers (mysql-connector-python). One connection per web request,
committed by app.py when the request succeeds."""
from contextlib import contextmanager

import mysql.connector
from flask import g

import config


def connect(use_database=True):
    return mysql.connector.connect(
        host=config.DB_HOST, port=config.DB_PORT,
        user=config.DB_USER, password=config.DB_PASSWORD,
        database=config.DB_NAME if use_database else None,
        charset='utf8mb4', collation='utf8mb4_unicode_ci',
        autocommit=False, connection_timeout=10)


@contextmanager
def cursor(cx):
    """Dict cursor that is always closed. Rows come back as {'column': value}."""
    c = cx.cursor(dictionary=True)
    try:
        yield c
    finally:
        c.close()


def conn():
    if 'db' not in g:
        g.db = connect()
    return g.db


def q(sql, args=()):
    """Run a SELECT, return a list of dicts."""
    with cursor(conn()) as c:
        c.execute(sql, args)
        return c.fetchall()


def q1(sql, args=()):
    """Run a SELECT, return one dict (or None)."""
    rows = q(sql, args)
    return rows[0] if rows else None


def ex(sql, args=(), count=False):
    """Run INSERT/UPDATE/DELETE. Returns the new id, or the number of changed rows if count=True."""
    with cursor(conn()) as c:
        c.execute(sql, args)
        return c.rowcount if count else c.lastrowid


def close(_exc=None):
    cx = g.pop('db', None)
    if cx is not None:
        try:
            cx.rollback()      # anything not committed is thrown away
        except mysql.connector.Error:
            pass
        finally:
            cx.close()
