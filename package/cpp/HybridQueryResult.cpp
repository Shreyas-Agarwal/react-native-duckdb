#include "HybridQueryResult.hpp"
#include <stdexcept>

namespace margelo::nitro::rnduckdb {

namespace {

using Kind = capi::Column::Kind;

// The typed array that JavaScript has to use, or nullptr for text and BLOB.
const char* dtypeOf(Kind kind) {
  switch (kind) {
    case Kind::Int8: return "int8";
    case Kind::Int16: return "int16";
    case Kind::Int32: return "int32";
    case Kind::Int64: return "bigint64";
    case Kind::Boolean:
    case Kind::Uint8: return "uint8";
    case Kind::Uint16: return "uint16";
    case Kind::Uint32: return "uint32";
    case Kind::Uint64: return "biguint64";
    case Kind::Float: return "float32";
    case Kind::Double: return "float64";
    case Kind::Text:
    case Kind::Blob: return nullptr;
  }
  return nullptr;
}

// Without a copy. JavaScript keeps the memory alive, also after the result is gone.
std::shared_ptr<ArrayBuffer> share(const std::shared_ptr<capi::Bytes>& bytes) {
  return ArrayBuffer::wrap(bytes->data(), bytes->size(), [bytes]() {});
}

std::string textAt(const capi::Column& column, size_t row) {
  return std::string(column.bytes(row));
}

std::shared_ptr<ArrayBuffer> blobAt(const capi::Column& column, size_t row) {
  auto bytes = column.bytes(row);
  return ArrayBuffer::copy(reinterpret_cast<const uint8_t*>(bytes.data()), bytes.size());
}

// For getColumn(), with one entry per row.
template <typename TValue>
std::vector<std::variant<NullType, TValue>> listOf(
    const capi::Rows& rows, const capi::Column& column, TValue (*valueAt)(const capi::Column&, size_t)) {
  std::vector<std::variant<NullType, TValue>> values;
  values.reserve(rows.count);
  for (size_t row = 0; row < rows.count; row++) {
    if (column.isNull(row)) {
      values.emplace_back(nitro::null);
    } else {
      values.emplace_back(valueAt(column, row));
    }
  }
  return values;
}

jsi::Value valueAt(jsi::Runtime& rt, const capi::Column& column, size_t row) {
  if (column.isNull(row)) return jsi::Value::null();
  switch (column.kind) {
    case Kind::Boolean: return column.number<bool>(row);
    case Kind::Int8: return static_cast<double>(column.number<int8_t>(row));
    case Kind::Int16: return static_cast<double>(column.number<int16_t>(row));
    case Kind::Int32: return static_cast<double>(column.number<int32_t>(row));
    case Kind::Int64: return jsi::BigInt::fromInt64(rt, column.number<int64_t>(row));
    case Kind::Uint8: return static_cast<double>(column.number<uint8_t>(row));
    case Kind::Uint16: return static_cast<double>(column.number<uint16_t>(row));
    case Kind::Uint32: return static_cast<double>(column.number<uint32_t>(row));
    case Kind::Uint64: return jsi::BigInt::fromUint64(rt, column.number<uint64_t>(row));
    case Kind::Float: return static_cast<double>(column.number<float>(row));
    case Kind::Double: return column.number<double>(row);
    case Kind::Text: {
      auto text = column.bytes(row);
      return jsi::String::createFromUtf8(
        rt, reinterpret_cast<const uint8_t*>(text.data()), text.size());
    }
    case Kind::Blob:
      return JSIConverter<std::shared_ptr<ArrayBuffer>>::toJSI(rt, blobAt(column, row));
  }
  return jsi::Value::null();
}

} // namespace

HybridQueryResult::HybridQueryResult(capi::Result result)
    : HybridObject(TAG),
      _columnNames(result.columnNames()),
      _columnTypes(result.columnTypes()),
      _rowsChanged(result.changedRows()),
      _rows(result.takeRows()) {}

HybridQueryResult::HybridQueryResult(std::vector<std::string> columnNames,
                                     std::vector<std::string> columnTypes,
                                     capi::Rows rows)
    : HybridObject(TAG),
      _columnNames(std::move(columnNames)),
      _columnTypes(std::move(columnTypes)),
      _rows(std::move(rows)) {}

double HybridQueryResult::getRowCount() {
  return static_cast<double>(_rows.count);
}

double HybridQueryResult::getRowsChanged() {
  return static_cast<double>(_rowsChanged);
}

double HybridQueryResult::getColumnCount() {
  return static_cast<double>(_columnNames.size());
}

std::vector<std::string> HybridQueryResult::getColumnNames() {
  return _columnNames;
}

std::vector<std::string> HybridQueryResult::getColumnTypes() {
  return _columnTypes;
}

ColumnData HybridQueryResult::getColumn(double index) {
  auto idx = static_cast<size_t>(index);
  if (idx >= _rows.columns.size()) {
    throw std::runtime_error("[DuckDB] Column index " + std::to_string(idx) +
                              " out of bounds (have " + std::to_string(_rows.columns.size()) + " columns)");
  }

  const auto& column = _rows.columns[idx];
  if (auto* dtype = dtypeOf(column.kind)) {
    return NumericColumn(share(column.values), share(column.validity), dtype);
  }

  if (column.kind == Kind::Blob) return listOf(_rows, column, blobAt);
  return listOf(_rows, column, textAt);
}

void HybridQueryResult::loadHybridMethods() {
  HybridQueryResultSpec::loadHybridMethods();
  // In place of toRows() below. Nitro would first need all rows as C++ values, which takes several
  // times the memory of the result.
  registerHybrids(this, [](Prototype& prototype) {
    prototype.registerRawHybridMethod("toRows", 0, &HybridQueryResult::toRowsRaw);
  });
}

jsi::Value HybridQueryResult::toRowsRaw(jsi::Runtime& rt, const jsi::Value& /*thisVal*/,
                                        const jsi::Value* /*args*/, size_t /*count*/) {
  std::vector<jsi::PropNameID> names;
  names.reserve(_columnNames.size());
  for (const auto& name : _columnNames) names.push_back(jsi::PropNameID::forUtf8(rt, name));

  jsi::Array rows(rt, _rows.count);
  for (size_t r = 0; r < _rows.count; r++) {
    jsi::Object row(rt);
    for (size_t c = 0; c < names.size(); c++) {
      row.setProperty(rt, names[c], valueAt(rt, _rows.columns[c], r));
    }
    rows.setValueAtIndex(rt, r, std::move(row));
  }
  return rows;
}

std::vector<std::unordered_map<std::string, DuckDBValue>> HybridQueryResult::toRows() {
  // Nitro needs this one to exist, but JavaScript always gets toRowsRaw().
  throw std::runtime_error("[DuckDB] toRows() can only be called from JavaScript");
}

size_t HybridQueryResult::getExternalMemorySize() noexcept {
  size_t size = 0;
  for (const auto& column : _rows.columns) size += column.size();
  return size;
}

} // namespace margelo::nitro::rnduckdb
