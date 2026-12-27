#include "RowsReader.hpp"
#include <limits>
#include <stdexcept>
#include <utility>

namespace margelo::nitro::rnduckdb::capi {

namespace {

std::pair<Column::Kind, size_t> kindOf(duckdb_type id) {
  using Kind = Column::Kind;
  switch (id) {
    case DUCKDB_TYPE_BOOLEAN: return {Kind::Boolean, 1};
    case DUCKDB_TYPE_TINYINT: return {Kind::Int8, 1};
    case DUCKDB_TYPE_SMALLINT: return {Kind::Int16, 2};
    case DUCKDB_TYPE_INTEGER: return {Kind::Int32, 4};
    case DUCKDB_TYPE_BIGINT: return {Kind::Int64, 8};
    case DUCKDB_TYPE_UTINYINT: return {Kind::Uint8, 1};
    case DUCKDB_TYPE_USMALLINT: return {Kind::Uint16, 2};
    case DUCKDB_TYPE_UINTEGER: return {Kind::Uint32, 4};
    case DUCKDB_TYPE_UBIGINT: return {Kind::Uint64, 8};
    case DUCKDB_TYPE_FLOAT: return {Kind::Float, 4};
    case DUCKDB_TYPE_DOUBLE: return {Kind::Double, 8};
    case DUCKDB_TYPE_BLOB: return {Kind::Blob, 0};
    default: return {Kind::Text, 0};
  }
}

bool isTimestamp(duckdb_type id) {
  return id == DUCKDB_TYPE_TIMESTAMP || id == DUCKDB_TYPE_TIMESTAMP_S ||
    id == DUCKDB_TYPE_TIMESTAMP_MS || id == DUCKDB_TYPE_TIMESTAMP_NS ||
    id == DUCKDB_TYPE_TIMESTAMP_TZ;
}

} // namespace

RowsReader::RowsReader(const std::vector<std::string>& names, const std::vector<Type>& types) {
  _targets.reserve(types.size());
  for (size_t i = 0; i < types.size(); i++) {
    if (!types[i].isKnown()) {
      throw std::runtime_error(
        "[DuckDB] Cannot read the column \"" + names[i] +
        "\", because DuckDB does not pass on its type. Convert it to text in the query, with CAST(... AS VARCHAR).");
    }
    auto [kind, width] = kindOf(types[i].id);
    _targets.push_back({names[i], types[i], kind, width, {}, {}, {}});
  }
}

void RowsReader::append(duckdb_data_chunk chunk) {
  auto count = static_cast<size_t>(duckdb_data_chunk_get_size(chunk));
  for (size_t i = 0; i < _targets.size(); i++) {
    auto& target = _targets[i];
    VectorView view(target.type, duckdb_data_chunk_get_vector(chunk, i));

    auto* valid = target.validity.extend(count);
    if (!view.validity() && target.type.id != DUCKDB_TYPE_SQLNULL) {
      std::memset(valid, 1, count);
    } else {
      for (size_t row = 0; row < count; row++) valid[row] = view.isNull(row) ? 0 : 1;
    }

    if (target.width > 0) {
      appendNumbers(target, view, count);
    } else {
      appendBytes(target, view, count);
    }
  }
  _count += count;
}

void RowsReader::appendNumbers(Target& target, const VectorView& view, size_t count) {
  auto* values = target.values.extend(count * target.width);
  std::memcpy(values, view.data(), count * target.width);
  if (!view.validity()) return;
  // DuckDB leaves anything in the place of a NULL.
  for (size_t row = 0; row < count; row++) {
    if (view.isNull(row)) std::memset(values + row * target.width, 0, target.width);
  }
}

void RowsReader::appendBytes(Target& target, const VectorView& view, size_t count) {
  bool isFirst = target.offsets.size() == 0;
  auto* offsets = reinterpret_cast<uint32_t*>(
    target.offsets.extend((count + (isFirst ? 1 : 0)) * sizeof(uint32_t)));
  if (isFirst) *offsets++ = 0;

  size_t end = target.values.size();
  auto setEnd = [&](size_t row) {
    if (end > std::numeric_limits<uint32_t>::max()) {
      throw std::runtime_error(
        "[DuckDB] The column \"" + target.name + "\" has more than 4 GB of data. Read it with stream().");
    }
    offsets[row] = static_cast<uint32_t>(end);
  };

  if (target.type.id == DUCKDB_TYPE_VARCHAR || target.type.id == DUCKDB_TYPE_BLOB) {
    size_t start = end;
    for (size_t row = 0; row < count; row++) {
      if (!view.isNull(row)) end += view.bytes(row).size();
      setEnd(row);
    }
    auto* values = target.values.extend(end - start);
    for (size_t row = 0; row < count; row++) {
      if (view.isNull(row)) continue;
      auto bytes = view.bytes(row);
      std::memcpy(values, bytes.data(), bytes.size());
      values += bytes.size();
    }
    return;
  }

  std::string text;
  size_t start = end;
  for (size_t row = 0; row < count; row++) {
    if (!view.isNull(row)) {
      size_t begin = text.size();
      view.appendText(row, text);
      if (isTimestamp(target.type.id)) {
        // 2024-03-15T10:30:00, as in ISO 8601. DuckDB has a space there.
        auto space = text.find(' ', begin);
        if (space != std::string::npos && space - begin >= 10) text[space] = 'T';
      }
    }
    end = start + text.size();
    setEnd(row);
  }
  std::memcpy(target.values.extend(text.size()), text.data(), text.size());
}

Rows RowsReader::finish() {
  Rows rows;
  rows.count = _count;
  rows.columns.reserve(_targets.size());
  for (auto& target : _targets) {
    bool hasOffsets = target.width == 0;
    if (hasOffsets && target.offsets.size() == 0) {
      std::memset(target.offsets.extend(sizeof(uint32_t)), 0, sizeof(uint32_t));
    }
    rows.columns.push_back({
      target.kind,
      target.values.finish(),
      target.validity.finish(),
      hasOffsets ? target.offsets.finish() : nullptr,
    });
  }
  return rows;
}

} // namespace margelo::nitro::rnduckdb::capi
