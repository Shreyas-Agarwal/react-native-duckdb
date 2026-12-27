#pragma once

#include "Column.hpp"
#include "Type.hpp"
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace margelo::nitro::rnduckdb::capi {

// What a query returned. DuckDB still holds the rows, or finds them on the way if it is a stream.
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

  // Copies the next rows of a stream, or returns nothing at the end. Throws if the query fails
  // partway through.
  std::optional<Rows> nextRows();

private:
  Result() = default;

  struct DestroyChunk {
    void operator()(duckdb_data_chunk chunk) const { duckdb_destroy_data_chunk(&chunk); }
  };
  using Chunk = std::unique_ptr<_duckdb_data_chunk, DestroyChunk>;

  // Empty at the end.
  Chunk nextChunk();

  // DuckDB hands over each row once, so they are kept from the first time they are needed.
  Rows& rows();

  duckdb_result _handle{};
  std::vector<std::string> _names;
  std::vector<Type> _types;
  std::optional<Rows> _rows;
};

} // namespace margelo::nitro::rnduckdb::capi
