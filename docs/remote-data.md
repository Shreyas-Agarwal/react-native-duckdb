# Remote Data (httpfs)

The `httpfs` extension enables querying remote Parquet, CSV, and JSON files over HTTPS directly from SQL. No download step required -- DuckDB streams the data on demand.

## Enable the extension

Add `httpfs` to your extension list, along with the format extensions you need:

```json
{
  "react-native-duckdb": {
    "build": {
      "extensions": ["core_functions", "parquet", "json", "httpfs"]
    }
  }
}
```

For Expo, use the plugin config in `app.json`:

```json
["react-native-duckdb", { "extensions": ["core_functions", "parquet", "json", "httpfs"] }]
```

No `LOAD` statement is needed -- httpfs activates automatically when a query references an `https://` URL.

## Query remote files

```sql
-- Remote Parquet
SELECT * FROM 'https://example.com/data.parquet';

-- Remote CSV
SELECT * FROM read_csv('https://example.com/data.csv');

-- Remote JSON
SELECT * FROM read_json('https://example.com/data.json');

-- Filter and aggregate remotely-hosted data
SELECT country, count(*) AS cnt
FROM 'https://example.com/users.parquet'
WHERE active = true
GROUP BY country
ORDER BY cnt DESC
LIMIT 10;
```

Each format requires its corresponding extension (`parquet`, `json`). CSV is built-in.

A CSV file is downloaded twice if you stream the query, if it has parameters or an `onProgress` callback, or if there are several statements in one call: once to find its columns, and once to read it. To download it once, copy it into a table first, with `CREATE TABLE data AS SELECT * FROM read_csv('https://...')` in a call of its own.

## Configuration

Configure httpfs behavior via SQL `SET` statements:

| Setting | Default | Description |
|---------|---------|-------------|
| `http_timeout` | `30` | Connection timeout in seconds |
| `http_retries` | `3` | Number of retry attempts on failure |
| `http_retry_wait_ms` | `100` | Wait between retries in milliseconds |
| `http_retry_backoff` | `4.0` | Exponential backoff multiplier |
| `http_keep_alive` | `true` | Reuse TCP connections across requests |
| `enable_curl_server_cert_verification` | `true` | Check the certificate of HTTPS servers |
| `ca_cert_file` | Android: the certificates the system trusts | File with the certificates to trust |
| `http_proxy` | *(none)* | HTTP proxy URL |

```sql
SET http_timeout = 60;
SET http_retries = 5;
SET http_retry_wait_ms = 200;
SET http_retry_backoff = 2.0;
SET http_keep_alive = true;
```

## iOS App Transport Security

HTTPS URLs satisfy iOS ATS requirements by default. No additional configuration is needed.

For HTTP (non-secure) URLs, you would need to add an ATS exception to `Info.plist`. This is not recommended for production.

## Certificate validation

HTTPS servers have to show a certificate that the phone trusts. On Android, the library collects the system's certificates in one file and sets `ca_cert_file` to it, without those the user turned off in Android's settings. Like in other apps, certificates that the user added are not trusted. To trust others, run `SET GLOBAL ca_cert_file = '/path/to/file.pem'` after opening the database. DuckDB does not accept this setting in `open()`.

Old Android versions do not know newer certificate issuers. Android 7.0 refuses many servers that use Let's Encrypt, including `raw.githubusercontent.com`, because it does not have the ISRG Root X1 certificate.

On iOS this has not been tested yet.

## Proxy support

DuckDB httpfs accepts `SET http_proxy` for proxy configuration:

```sql
SET http_proxy = 'http://proxy.example.com:8080';
```

Behavior may vary by platform. Test in your environment.

## Binary size impact

httpfs adds OpenSSL and libcurl to your app binary: approximately **2-4 MB per platform**. This is the largest binary size impact of any extension.

## Full example

```sql
-- Configure for slower networks
SET http_timeout = 60;
SET http_retries = 5;

-- Query a remote Parquet dataset
CREATE TABLE local_copy AS
    SELECT * FROM 'https://example.com/dataset.parquet'
    WHERE date >= '2024-01-01';

-- The data is now local -- no more network calls
SELECT count(*), avg(value)
FROM local_copy
GROUP BY category;
```

## Pitfalls

**Binary size.** httpfs is the heaviest extension (~2-4 MB per platform) due to OpenSSL and libcurl dependencies. Only include it if you need remote file access.

**Network latency.** Remote queries are subject to network conditions. For repeated queries against the same data, materialize the result into a local table with `CREATE TABLE ... AS SELECT`.

**No S3/GCS authentication.** The mobile httpfs extension supports public HTTPS URLs. Cloud storage authentication (S3 signatures, GCS tokens) is not available on mobile.

---

*Part of [react-native-duckdb](../README.md) -- see [API Reference](API.md) for the full API.*
