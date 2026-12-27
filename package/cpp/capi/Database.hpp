#pragma once

#include <string>
#include <unordered_map>
#include "duckdb.h"

// The classes in this folder are the only code that calls DuckDB's C API. Each one owns a handle
// and releases it, and turns DuckDB's errors into exceptions that start with "[DuckDB]".
namespace margelo::nitro::rnduckdb::capi {

class Database {
public:
  using Settings = std::unordered_map<std::string, std::string>;

  // Opens the file, or creates it. `path` can be ":memory:".
  // `settings` are applied after `defaults`, so they win.
  Database(const std::string& path, const Settings& defaults, const Settings& settings);
  ~Database() { duckdb_close(&_handle); }

  Database(const Database&) = delete;
  Database& operator=(const Database&) = delete;

private:
  friend class Connection;
  duckdb_database _handle = nullptr;
};

} // namespace margelo::nitro::rnduckdb::capi
