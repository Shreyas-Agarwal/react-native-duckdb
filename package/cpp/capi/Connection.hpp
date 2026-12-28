#pragma once

#include "Database.hpp"
#include "Result.hpp"
#include <string>

namespace margelo::nitro::rnduckdb::capi {

class Connection {
public:
  // Keeps the database open for as long as the connection exists.
  explicit Connection(const Database& database);
  ~Connection() { duckdb_disconnect(&_handle); }

  Connection(const Connection&) = delete;
  Connection& operator=(const Connection&) = delete;

  // Runs SQL text without parameters. With several statements, the result is that of the last one.
  Result query(const std::string& sql);

  // Changes a setting of this connection. Returns false if DuckDB refuses, which it always does
  // when the app has locked the settings with lock_configuration.
  bool set(const std::string& name, const std::string& value);

  // The same, for every connection to the database, also those that are opened later.
  bool setGlobal(const std::string& name, const std::string& value);

  // Stops what the connection is doing. Can be called from any thread.
  void interrupt() { duckdb_interrupt(_handle); }

  // How far the running query is, from 0 to 100, or -1 if DuckDB does not know.
  double progress() { return duckdb_query_progress(_handle).percentage; }

  duckdb_connection handle() const { return _handle; }

private:
  bool runSet(const std::string& target, const std::string& value);

  duckdb_connection _handle = nullptr;
};

} // namespace margelo::nitro::rnduckdb::capi
