#pragma once

#include "Connection.hpp"
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace margelo::nitro::rnduckdb::capi {

// Collects rows for one table, and writes them all at once.
//
// All functions throw if DuckDB refuses. A value is checked when it is added, and what the table
// requires, such as a unique key, when the rows are written.
class Appender {
public:
  // DuckDB writes by itself once it has collected 204,800 rows. Call flush() before that, because
  // DuckDB does not wait until the connection is free.
  static constexpr uint64_t maxRows = 200'000;

  Appender(const Connection& connection, const std::string& table);

  // Does not write what is left.
  ~Appender();

  Appender(const Appender&) = delete;
  Appender& operator=(const Appender&) = delete;

  void addNull();
  void add(bool value);
  void add(int64_t value);
  void add(uint64_t value);
  void add(double value);
  void add(std::string_view value);
  void addBlob(const uint8_t* data, size_t size);
  void endRow();

  // Complete rows that have not been written yet.
  uint64_t rowCount() const { return _rowCount; }

  // Whether the last row has some of its values, but not all of them.
  bool isInsideRow() const { return _column != 0; }

  // Writes the collected rows. If this fails, DuckDB keeps them, so do not call it again.
  void flush();

private:
  Appender() = default;

  void check(duckdb_state state) const;
  void checkAdded(duckdb_state state);

  duckdb_appender _handle = nullptr;
  // For each column, whether it holds text.
  std::vector<bool> _isText;
  size_t _column = 0;
  uint64_t _rowCount = 0;
};

} // namespace margelo::nitro::rnduckdb::capi
