#pragma once

#include <string>

namespace margelo::nitro::rnduckdb {

// A file with the certificates that Android trusts, which httpfs needs to check HTTPS servers.
// Android has one file per certificate, in folders that DuckDB does not know. This joins them, once
// per start of the app. Empty if that fails, and then HTTPS fails too.
const std::string& caCertificatesFile();

} // namespace margelo::nitro::rnduckdb
