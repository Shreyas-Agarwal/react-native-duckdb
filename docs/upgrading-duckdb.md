# Upgrading from DuckDB 1.x

This library uses DuckDB 2.0. This page is for apps that have database files or SQL from DuckDB 1.x.

## Database files

| File | DuckDB 2.0 | DuckDB 1.4 |
|------|------------|------------|
| Made by 1.4 | Reads and writes it | Reads and writes it, in our test also after 2.0 added rows |
| Made by 2.0 | Reads and writes it | **Cannot open it** |
| Made by 2.0 with `storage_compatibility_version` | Reads and writes it | Reads and writes it |

**Updating your app is safe.** A file keeps the format it was made with, and 2.0 does not convert it. If the old app was stopped before it had saved everything, 2.0 also recovers the changes in the `.wal` file. Our tests do this with a file from 1.4.4.

**Sharing files needs care.** If your app sends its database to a server or computer with DuckDB 1.x, either update that side first, or let your app make files in the older format:

```ts
const db = HybridDuckDB.open('shared.duckdb', { storage_compatibility_version: 'v1.4.0' })
```

This only affects new files. To see the format of an open database:

```sql
SELECT database_name, tags FROM duckdb_databases() WHERE NOT internal;
```

`v1.0.0+` or `v1.4.0+` means that DuckDB 1.4 can read it, and `v2.0.0+` that it cannot.

**Full-text search indexes** from 1.4 keep working. In DuckDB 2.0.0, searching them could run out of memory, as [pietgk's fork](https://github.com/pietgk/react-native-duckdb) found. DuckDB 2.0.1, which this library uses, does not have that problem.

## Lambdas

DuckDB 2.0 gives an error for lambdas with an arrow, and 2.1 removes them. Use `lambda` instead:

```sql
-- Before
SELECT list_transform([1, 2, 3], x -> x + 1);
-- Now
SELECT list_transform([1, 2, 3], lambda x: x + 1);
```

Views and macros that were saved with an arrow by 1.4 still work in 2.0. Create them again with `lambda` before 2.1. The arrow for JSON, as in `data -> 'name'`, has not changed.

## Time zones and sorting

DuckDB 2.0 has its own code for these, where 1.x used the ICU library. You still need the `icu` extension. We compared 1.4.4 and 2.0.1 with 8 time zones and 16 collations:

- **Sorting:** the order was the same everywhere.
- **Time zones:** the times were the same, except for Morocco (`Africa/Casablanca`) in July 2045, because the two versions have different rules for it.
- **Old dates:** as text, a time zone offset now includes seconds, such as `+00:29:46` for Zurich in 1890. It was `+00:29`.
- **`icu_sort_key()`** returns other values. Do not compare them with values saved by 1.x. Indexes on columns with a collation are not affected.

## Other changes

- Filtering on the score of a full-text search needs a [subquery](fts.md#search-with-bm25).
- The type of a column with only `NULL`, as in `SELECT NULL`, is now `"NULL"`. It was `INTEGER`.
- `EXPLAIN` and profiles have other names in them.
- Servers with a certificate that the phone does not trust are [refused](remote-data.md#certificate-validation).
