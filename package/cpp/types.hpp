#pragma once

#include <vector>
#include <string>
#include <variant>
#include <memory>
#include <optional>
#include <unordered_map>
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
// TS: NumericColumn | (string | null)[] | (ArrayBuffer | null)[]
using ColumnData = std::variant<
  NumericColumn,
  std::vector<std::variant<NullType, std::string>>,
  std::vector<std::variant<NullType, std::shared_ptr<ArrayBuffer>>>>;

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
