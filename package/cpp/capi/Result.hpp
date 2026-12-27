#pragma once

#include "Column.hpp"
#include "Type.hpp"
#include <optional>
#include <string>
#include <vector>

namespace margelo::nitro::rnduckdb::capi {

// What a query returned. DuckDB has already run it, and still holds the rows.
class Result {
public:
  // Takes over what DuckDB returned, and throws if it is an error.
  static Result checked(duckdb_state state, duckdb_result handle);
  ~Result() { duckdb_destroy_result(&_handle); }

  Result(Result&& other) noexcept;
  Result& operator=(Result&& other) noexcept;
  Result(const Result&) = delete;
  Result& operator=(const Result&) = delete;

  std::vector<std::string> columnNames() const { return _names; }
  std::vector<std::string> columnTypes() const;

  // Whether the statement returns rows, such as a SELECT, even if there are none this time.
  bool returnsRows() const;

  // How many rows the statement inserted, updated or deleted.
  int64_t changedRows();

  // Copies all rows out of DuckDB. Can be called once.
  Rows takeRows();

private:
  Result() = default;

  // DuckDB hands over each row once, so they are kept from the first time they are needed.
  Rows& rows();

  duckdb_result _handle{};
  std::vector<std::string> _names;
  std::vector<Type> _types;
  std::optional<Rows> _rows;
};

} // namespace margelo::nitro::rnduckdb::capi
