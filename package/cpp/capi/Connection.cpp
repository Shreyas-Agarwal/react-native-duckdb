#include "Connection.hpp"
#include <stdexcept>

namespace margelo::nitro::rnduckdb::capi {

Connection::Connection(const Database& database) {
  if (duckdb_connect(database._handle, &_handle) != DuckDBSuccess) {
    throw std::runtime_error("[DuckDB] Cannot connect to the database");
  }
  // DuckDB only knows the progress of a query if this is on when the query starts. It is turned
  // on once, because it takes a statement of its own. If the settings are locked, it stays off.
  set("enable_progress_bar_print", "false");
  set("enable_progress_bar", "true");
  // DuckDB 2.0 lets a stream read 10 MB ahead. With 1 MB, as in 1.4, a stream needs less memory and
  // its first rows come sooner, and it is not slower.
  set("streaming_buffer_size", "1MB");
}

Result Connection::query(const std::string& sql) {
  duckdb_result result{};
  auto state = duckdb_query(_handle, sql.c_str(), &result);
  return Result::checked(state, result);
}

bool Connection::set(const std::string& name, const std::string& value) { return runSet(name, value); }

bool Connection::setGlobal(const std::string& name, const std::string& value) {
  return runSet("GLOBAL " + name, value);
}

bool Connection::runSet(const std::string& target, const std::string& value) {
  std::string sql = "SET " + target + " = '";
  for (char c : value) {
    if (c == '\'') sql += '\'';
    sql += c;
  }
  sql += "'";
  duckdb_result result{};
  auto state = duckdb_query(_handle, sql.c_str(), &result);
  duckdb_destroy_result(&result);
  return state == DuckDBSuccess;
}

} // namespace margelo::nitro::rnduckdb::capi
