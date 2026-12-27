#include "Result.hpp"
#include "RowsReader.hpp"
#include <stdexcept>
#include <utility>

namespace margelo::nitro::rnduckdb::capi {

Result Result::checked(duckdb_state state, duckdb_result handle) {
  Result result;
  result._handle = handle;
  if (state != DuckDBSuccess) {
    auto* error = duckdb_result_error(&handle);
    throw std::runtime_error(std::string("[DuckDB] ") + (error ? error : "Cannot run the statement"));
  }
  auto count = duckdb_column_count(&handle);
  for (idx_t i = 0; i < count; i++) {
    result._names.emplace_back(duckdb_column_name(&handle, i));
    auto type = duckdb_column_logical_type(&handle, i);
    result._types.emplace_back(type);
    duckdb_destroy_logical_type(&type);
  }
  return result;
}

Result::Result(Result&& other) noexcept
    : _handle(std::exchange(other._handle, {})),
      _names(std::move(other._names)),
      _types(std::move(other._types)),
      _rows(std::move(other._rows)) {}

Result& Result::operator=(Result&& other) noexcept {
  std::swap(_handle, other._handle);
  std::swap(_names, other._names);
  std::swap(_types, other._types);
  std::swap(_rows, other._rows);
  return *this;
}

std::vector<std::string> Result::columnTypes() const {
  std::vector<std::string> names;
  names.reserve(_types.size());
  for (const auto& type : _types) names.push_back(type.name);
  return names;
}

Result::Chunk Result::nextChunk() {
  Chunk chunk(duckdb_fetch_chunk(_handle));
  if (chunk) return chunk;
  if (auto* error = duckdb_result_error(&_handle)) {
    throw std::runtime_error(std::string("[DuckDB] ") + error);
  }
  // DuckDB also returns nothing, without an error, if it runs out of memory while it copies a
  // chunk. If there are more rows after it, this was not the end.
  if (Chunk(duckdb_fetch_chunk(_handle))) {
    throw std::runtime_error("[DuckDB] Cannot read all rows of the result");
  }
  return nullptr;
}

std::optional<Rows> Result::nextRows() {
  auto chunk = nextChunk();
  if (!chunk) return std::nullopt;
  RowsReader reader(_names, _types);
  reader.append(chunk.get());
  return reader.finish();
}

Rows& Result::rows() {
  if (!_rows) {
    RowsReader reader(_names, _types);
    while (auto chunk = nextChunk()) reader.append(chunk.get());
    _rows = reader.finish();
  }
  return *_rows;
}

Rows Result::takeRows() {
  return std::move(rows());
}

bool Result::returnsRows() const {
  return duckdb_result_return_type(_handle) == DUCKDB_RESULT_TYPE_QUERY_RESULT;
}

int64_t Result::changedRows() {
  auto returns = duckdb_result_return_type(_handle);
  // DuckDB 1.4.4 marks CREATE TABLE ... AS as returning nothing, although it returns this number.
  bool isCreate = returns == DUCKDB_RESULT_TYPE_NOTHING &&
    duckdb_result_statement_type(_handle) == DUCKDB_STATEMENT_TYPE_CREATE;
  if (returns != DUCKDB_RESULT_TYPE_CHANGED_ROWS && !isCreate) return 0;
  // A plain CREATE TABLE has the column for it, but no row.
  const auto& [count, columns] = rows();
  if (count != 1 || columns.size() != 1 || columns[0].kind != Column::Kind::Int64) return 0;
  return columns[0].number<int64_t>(0);
}

} // namespace margelo::nitro::rnduckdb::capi
