#pragma once

#include "Connection.hpp"
#include "duckdb_includes.hpp"

namespace margelo::nitro::rnduckdb {

// The C++ connection behind a C API connection, for the code that has not moved to the C API yet
// (docs/decisions/0007-c-api-port.md). In DuckDB 1.4 and 2.0, the handle is a pointer to it.
inline duckdb::Connection& cppConnection(const capi::Connection& connection) {
  return *reinterpret_cast<duckdb::Connection*>(connection.handle());
}

} // namespace margelo::nitro::rnduckdb
