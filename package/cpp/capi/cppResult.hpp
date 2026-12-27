#pragma once

#include "Result.hpp"
#include "RowsReader.hpp"
#include "duckdb_includes.hpp"
#include "duckdb/main/capi/capi_internal.hpp"
#include <memory>

namespace margelo::nitro::rnduckdb {

// From DuckDB's C++ classes to ours, for the code that has not moved to the C API yet
// (docs/decisions/0007-c-api-port.md). DuckDB's C API does the same inside.

inline capi::Result toResult(std::unique_ptr<duckdb::QueryResult> result) {
  duckdb_result handle;
  duckdb::DuckDBTranslateResult(duckdb::unique_ptr<duckdb::QueryResult>(result.release()), &handle);
  return capi::Result(handle);
}

inline capi::Type toType(duckdb::LogicalType& type) {
  return capi::Type(reinterpret_cast<duckdb_logical_type>(&type));
}

inline capi::Rows toRows(duckdb::DataChunk& chunk, const std::vector<std::string>& names, const std::vector<capi::Type>& types) {
  // DuckDB can hand over a column as one repeated value, or as references to a list of values.
  chunk.Flatten();
  capi::RowsReader reader(names, types);
  reader.append(reinterpret_cast<duckdb_data_chunk>(&chunk));
  return reader.finish();
}

} // namespace margelo::nitro::rnduckdb
