#pragma once

#include <vector>
#include <string>
#include <variant>
#include <memory>
#include <optional>
#include <unordered_map>
#include "duckdb_includes.hpp"
#include <NitroModules/Null.hpp>
#include <NitroModules/ArrayBuffer.hpp>
#include "NumericColumn.hpp"

namespace margelo::nitro::rnduckdb {

using namespace margelo::nitro;

// Matches the Nitrogen-generated variant for DuckDBValue:
// TS: null | boolean | number | Int64 | UInt64 | string | ArrayBuffer
using DuckDBValue = std::variant<NullType, bool, int64_t, uint64_t, std::shared_ptr<ArrayBuffer>, std::string, double>;
using DuckDBParams = std::vector<DuckDBValue>;

// Matches the Nitrogen-generated variant for ColumnData:
// TS: NumericColumn | (string | null)[]
using ColumnData = std::variant<NumericColumn, std::vector<std::variant<NullType, std::string>>>;

// These three are only for streaming, which has not moved to the C API yet. The other calls bind
// their parameters in queries.cpp.
inline duckdb::Value toValue(const DuckDBValue& value) {
  if (std::holds_alternative<bool>(value)) return duckdb::Value::BOOLEAN(std::get<bool>(value));
  if (std::holds_alternative<double>(value)) return duckdb::Value(std::get<double>(value));
  if (std::holds_alternative<int64_t>(value)) return duckdb::Value::BIGINT(std::get<int64_t>(value));
  if (std::holds_alternative<uint64_t>(value)) return duckdb::Value::UBIGINT(std::get<uint64_t>(value));
  if (std::holds_alternative<std::string>(value)) return duckdb::Value(std::get<std::string>(value));
  if (std::holds_alternative<std::shared_ptr<ArrayBuffer>>(value)) {
    const auto& buffer = std::get<std::shared_ptr<ArrayBuffer>>(value);
    return duckdb::Value::BLOB(buffer->data(), buffer->size());
  }
  return duckdb::Value();
}

// Convert JS param values to DuckDB Values for PreparedStatement::Execute()
inline duckdb::vector<duckdb::Value> toValues(const DuckDBParams& params) {
  duckdb::vector<duckdb::Value> values;
  values.reserve(params.size());
  for (const auto& value : params) values.push_back(toValue(value));
  return values;
}

// Deep-copy ArrayBuffer params for safe background thread access.
// JS ArrayBuffers are only valid during the synchronous call.
inline std::optional<DuckDBParams> copyParamsForBackground(
    const std::optional<DuckDBParams>& params) {
  if (!params) return std::nullopt;
  DuckDBParams copied;
  copied.reserve(params->size());
  for (const auto& value : *params) {
    if (std::holds_alternative<std::shared_ptr<ArrayBuffer>>(value)) {
      const auto& buffer = std::get<std::shared_ptr<ArrayBuffer>>(value);
      copied.push_back(ArrayBuffer::copy(buffer));
    } else {
      copied.push_back(value);
    }
  }
  return copied;
}

// Named params: Record<string, DuckDBValue> → unordered_map in C++
using DuckDBNamedParams = std::unordered_map<std::string, DuckDBValue>;

// Convert JS named param values to DuckDB BoundParameterData for PreparedStatement::Execute()
inline duckdb::case_insensitive_map_t<duckdb::BoundParameterData> toNamedValues(
    const DuckDBNamedParams& params) {
  duckdb::case_insensitive_map_t<duckdb::BoundParameterData> named;
  for (const auto& [key, value] : params) named[key] = duckdb::BoundParameterData(toValue(value));
  return named;
}

// Deep-copy named params (ArrayBuffers) for safe background thread access.
inline DuckDBNamedParams copyNamedParamsForBackground(
    const DuckDBNamedParams& params) {
  DuckDBNamedParams copied;
  for (const auto& [key, value] : params) {
    if (std::holds_alternative<std::shared_ptr<ArrayBuffer>>(value)) {
      const auto& buffer = std::get<std::shared_ptr<ArrayBuffer>>(value);
      copied[key] = ArrayBuffer::copy(buffer);
    } else {
      copied[key] = value;
    }
  }
  return copied;
}

} // namespace margelo::nitro::rnduckdb
