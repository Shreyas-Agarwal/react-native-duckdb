"""Makes fixtures/duckdb-1.4.duckdb and its .wal file, which the test suite opens with a newer DuckDB.

    uv run --python 3.13 --with duckdb==1.4.4 --with pytz example/device-tests/make-old-database.py

It ends without closing the database, like an app that is killed, so the last changes are only in
the .wal file.
"""

import os
from pathlib import Path

import duckdb

assert duckdb.__version__ == "1.4.4"
file = Path(__file__).parent / "fixtures" / "duckdb-1.4.duckdb"
wal = Path(f"{file}.wal")
file.unlink(missing_ok=True)
wal.unlink(missing_ok=True)

con = duckdb.connect(str(file))
con.execute("INSTALL icu; LOAD icu; INSTALL fts; LOAD fts; SET TimeZone = 'UTC'")
con.execute("""
    CREATE TYPE kind AS ENUM ('bus', 'tram');
    CREATE SEQUENCE numbers START 100;
    CREATE TABLE stops (
        id INTEGER PRIMARY KEY, name VARCHAR COLLATE de, price DECIMAL(10, 2), opened TIMESTAMPTZ,
        lines VARCHAR[], position STRUCT(lat DOUBLE, lon DOUBLE), kind kind, big HUGEINT
    );
    INSERT INTO stops
    SELECT i, 'Zürich ' || i, i * 1.25, TIMESTAMPTZ '2024-01-15 12:00:00+00' + INTERVAL (i) HOUR,
        ['a', 'b' || i], {'lat': 47 + i / 1000, 'lon': 8.5},
        (CASE WHEN i % 2 = 0 THEN 'bus' ELSE 'tram' END)::kind, i::HUGEINT * 10000000000000000000
    FROM range(1000) t(i);
    CREATE INDEX stops_name ON stops (name);
    CREATE VIEW arrow_view AS SELECT list_transform([1, 2, 3], x -> x + 1) AS list;
    CREATE MACRO arrow_macro(list) AS list_transform(list, x -> x * 2);
    CREATE TABLE books (id INTEGER, title VARCHAR);
    INSERT INTO books VALUES (1, 'databases on phones'), (2, 'cooking'), (3, 'a database history');
""")
con.execute("PRAGMA create_fts_index('books', 'id', 'title')")
con.execute("CHECKPOINT")

con.execute("""
    INSERT INTO stops (id, name) VALUES (1000, 'Genève');
    UPDATE stops SET name = 'Bern' WHERE id = 5;
    DELETE FROM stops WHERE id = 6;
""")
assert wal.stat().st_size > 0
os._exit(0)
