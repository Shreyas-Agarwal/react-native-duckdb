#include "HybridAppender.hpp"
#include <stdexcept>
#include <string_view>
#include <type_traits>

namespace margelo::nitro::rnduckdb {

namespace {

// For an error that becomes part of a longer one.
std::string withoutPrefix(const std::exception& error) {
  constexpr std::string_view prefix = "[DuckDB] ";
  std::string_view text = error.what();
  if (text.starts_with(prefix)) text.remove_prefix(prefix.size());
  return std::string(text);
}

// getInt64() and getUint64() cut off what does not fit, so this checks first.
std::variant<int64_t, uint64_t> toInteger(jsi::Runtime& rt, const jsi::BigInt& bigint) {
  if (bigint.isInt64(rt)) return bigint.getInt64(rt);
  if (bigint.isUint64(rt)) return bigint.getUint64(rt);
  throw std::runtime_error(
    "[DuckDB] Cannot append the bigint " + bigint.toString(rt).utf8(rt) +
    ", because it does not fit in 64 bits. Append it as a string instead.");
}

} // namespace

HybridAppender::HybridAppender(const std::shared_ptr<QueuedConnection>& con, const std::string& table,
                               std::optional<double> flushEvery)
    : HybridObject(TAG), _con(con) {
  _appender = con->run(
    [&](const auto& turn) { return std::make_unique<capi::Appender>(turn.con, table); });
  if (flushEvery && *flushEvery > 0) {
    _flushEvery = static_cast<uint64_t>(*flushEvery);
  }
}

void HybridAppender::loadHybridMethods() {
  // Register all typed Nitro methods first (flush, close, appendColumns, etc.)
  HybridAppenderSpec::loadHybridMethods();

  // Now shadow appendRow and appendRows with raw JSI fast paths.
  //
  // Why: Nitro's default path converts JS arrays → vector<variant<...>> before
  // calling our C++ method. For appendRow this means:
  //   1. Allocate a std::vector on the heap
  //   2. For each element: walk a sequential canConvert() chain across 6 variant
  //      alternatives (~13 JSI calls per row on Hermes)
  //   3. Copy strings into std::string variants
  //   4. Pass the vector to appendRow(), which then unpacks each variant
  //
  // The raw path reads jsi::Value directly and hands it to DuckDB,
  // cutting heap allocations to zero and JSI calls to ~5/row.
  //
  // appendColumns is raw for another reason: a clear error for a bigint that is too large, which
  // Nitro otherwise refuses with a list of C++ types.
  //
  // registerHybrids with HybridAppender's own type key creates a separate
  // Prototype from HybridAppenderSpec's, so these raw methods shadow (not
  // collide with) the typed ones on the JS prototype chain.
  registerHybrids(this, [](Prototype& prototype) {
    prototype.registerRawHybridMethod("appendRow", 1, &HybridAppender::appendRowRaw);
    prototype.registerRawHybridMethod("appendRows", 1, &HybridAppender::appendRowsRaw);
    prototype.registerRawHybridMethod("appendColumns", 1, &HybridAppender::appendColumnsRaw);
  });
}

void HybridAppender::ensureOpen() {
  if (_closed) {
    throw std::runtime_error("[DuckDB] Appender is closed");
  }
  if (_invalidated) {
    throw std::runtime_error(
      "[DuckDB] Appender is invalidated after a failed flush. Create a new appender.");
  }
}

void HybridAppender::endRow() {
  _appender->endRow();
  _rowCount++;
  bool isDue = _flushEvery && _rowCount % *_flushEvery == 0;
  if (isDue || _appender->rowCount() >= capi::Appender::maxRows) flush();
}

void HybridAppender::write() {
  auto con = _con.lock();
  // Without rows there is nothing to wait for. Without a connection, DuckDB has an error for that.
  if (!con || _appender->rowCount() == 0) {
    _appender->flush();
    return;
  }
  con->run([&](const auto&) { _appender->flush(); });
}

void HybridAppender::appendSingleValue(const DuckDBValue& val) {
  std::visit([&](const auto& v) {
    using T = std::decay_t<decltype(v)>;
    if constexpr (std::is_same_v<T, NullType>) {
      _appender->addNull();
    } else if constexpr (std::is_same_v<T, std::shared_ptr<ArrayBuffer>>) {
      _appender->addBlob(v->data(), v->size());
    } else if constexpr (std::is_same_v<T, std::string>) {
      _appender->add(std::string_view(v));
    } else {
      _appender->add(v);
    }
  }, val);
}

// Type-dispatch a single jsi::Value and append it directly to DuckDB.
// Mirrors appendSingleValue() but operates on raw JSI values instead of
// std::variant, avoiding the variant construction + holds_alternative chain.
void HybridAppender::appendJSIValue(jsi::Runtime& rt, const jsi::Value& val) {
  if (val.isNull() || val.isUndefined()) {
    _appender->addNull();
  } else if (val.isBool()) {
    _appender->add(val.getBool());
  } else if (val.isNumber()) {
    _appender->add(val.getNumber());
  } else if (val.isString()) {
    _appender->add(std::string_view(val.getString(rt).utf8(rt)));
  } else if (val.isBigInt()) {
    std::visit([&](auto integer) { _appender->add(integer); }, toInteger(rt, val.getBigInt(rt)));
  } else if (val.isObject()) {
    auto obj = val.getObject(rt);
    if (obj.isArrayBuffer(rt)) {
      auto buf = obj.getArrayBuffer(rt);
      _appender->addBlob(buf.data(rt), buf.size(rt));
    } else {
      throw std::runtime_error("[DuckDB] Unsupported value type in appendRow");
    }
  } else {
    throw std::runtime_error("[DuckDB] Unsupported value type in appendRow");
  }
}

// Append one row from a JS array directly.
void HybridAppender::appendJSIRow(jsi::Runtime& rt, const jsi::Array& row, size_t colCount) {
  for (size_t i = 0; i < colCount; i++) {
    appendJSIValue(rt, row.getValueAtIndex(rt, i));
  }
  endRow();
}

// Raw JSI entry point for appendRow([val1, val2, ...]).
// Called directly by JSI — args[0] is the JS array, no Nitro conversion.
jsi::Value HybridAppender::appendRowRaw(jsi::Runtime& rt, const jsi::Value& /*thisVal*/,
                                        const jsi::Value* args, size_t count) {
  if (count < 1 || !args[0].isObject()) {
    throw jsi::JSError(rt, "[DuckDB] appendRow expects an array argument");
  }
  ensureOpen();

  auto arr = args[0].getObject(rt).getArray(rt);
  appendJSIRow(rt, arr, arr.size(rt));

  return jsi::Value::undefined();
}

// Raw JSI entry point for appendRows([[row1], [row2], ...]).
// Reads column count from the first row and processes all rows in a tight loop.
jsi::Value HybridAppender::appendRowsRaw(jsi::Runtime& rt, const jsi::Value& /*thisVal*/,
                                         const jsi::Value* args, size_t count) {
  if (count < 1 || !args[0].isObject()) {
    throw jsi::JSError(rt, "[DuckDB] appendRows expects an array argument");
  }
  ensureOpen();

  auto rows = args[0].getObject(rt).getArray(rt);
  size_t rowCount = rows.size(rt);
  if (rowCount == 0) return jsi::Value::undefined();

  // Get column count from first row
  auto firstRow = rows.getValueAtIndex(rt, 0).getObject(rt).getArray(rt);
  size_t colCount = firstRow.size(rt);

  // Process first row
  appendJSIRow(rt, firstRow, colCount);

  // Process remaining rows
  for (size_t r = 1; r < rowCount; r++) {
    auto row = rows.getValueAtIndex(rt, r).getObject(rt).getArray(rt);
    appendJSIRow(rt, row, colCount);
  }

  return jsi::Value::undefined();
}

// Raw JSI entry point for appendColumns([[column1], [column2], ...]).
// Converts all values first, so that no row is added if one of them has an unsupported type.
jsi::Value HybridAppender::appendColumnsRaw(jsi::Runtime& rt, const jsi::Value& /*thisVal*/,
                                            const jsi::Value* args, size_t count) {
  try {
    if (count < 1) throw std::runtime_error("[DuckDB] appendColumns expects an array argument");
    auto columnArrays = args[0].asObject(rt).asArray(rt);
    std::vector<std::vector<DuckDBValue>> columns(columnArrays.size(rt));
    for (size_t c = 0; c < columns.size(); c++) {
      auto array = columnArrays.getValueAtIndex(rt, c).asObject(rt).asArray(rt);
      auto size = array.size(rt);
      columns[c].reserve(size);
      for (size_t r = 0; r < size; r++) {
        auto value = array.getValueAtIndex(rt, r);
        if (value.isBigInt()) {
          std::visit([&](auto integer) { columns[c].emplace_back(integer); },
                     toInteger(rt, value.getBigInt(rt)));
        } else {
          columns[c].push_back(JSIConverter<DuckDBValue>::fromJSI(rt, value));
        }
      }
    }
    appendColumns(columns);
  } catch (const std::exception& e) {
    // Nitro puts the name of the method in front for the typed methods.
    throw jsi::JSError(rt, std::string("Appender.appendColumns(...): ") + e.what());
  }
  return jsi::Value::undefined();
}

void HybridAppender::appendRow(const std::vector<DuckDBValue>& values) {
  ensureOpen();
  for (const auto& val : values) {
    appendSingleValue(val);
  }
  endRow();
}

void HybridAppender::appendRows(const std::vector<std::vector<DuckDBValue>>& rows) {
  for (const auto& row : rows) {
    appendRow(row);
  }
}

void HybridAppender::appendColumns(const std::vector<std::vector<DuckDBValue>>& columns) {
  if (columns.empty()) return;

  auto rowCount = columns[0].size();
  for (size_t c = 1; c < columns.size(); c++) {
    if (columns[c].size() != rowCount) {
      throw std::runtime_error(
        "[DuckDB] All column arrays must have the same length. Column 0 has " +
        std::to_string(rowCount) + " rows, but column " + std::to_string(c) +
        " has " + std::to_string(columns[c].size()) + " rows.");
    }
  }

  ensureOpen();
  for (size_t r = 0; r < rowCount; r++) {
    for (size_t c = 0; c < columns.size(); c++) {
      appendSingleValue(columns[c][r]);
    }
    endRow();
  }
}

void HybridAppender::flush() {
  ensureOpen();
  try {
    write();
  } catch (const std::exception& e) {
    _invalidated = true;
    throw std::runtime_error(
      std::string("[DuckDB] Appender flush failed — appender is now invalid, create a new one: ") +
      withoutPrefix(e));
  }
}

void HybridAppender::close() {
  if (_closed) return;
  _closed = true;
  // Released at the end, without writing anything.
  struct Release {
    std::unique_ptr<capi::Appender>& appender;
    ~Release() { appender.reset(); }
  } releaseAfterwards{_appender};

  // If flush() failed, it has already reported these rows.
  if (_invalidated || _appender->rowCount() == 0) return;

  const std::string message = "[DuckDB] Appender is closed, but its last rows were not written: ";
  if (_appender->isInsideRow()) {
    throw std::runtime_error(message + "a row after them could not be appended");
  }
  try {
    write();
  } catch (const std::exception& e) {
    throw std::runtime_error(message + withoutPrefix(e));
  }
}

size_t HybridAppender::getExternalMemorySize() noexcept {
  return _closed ? 0 : (64 * 1024);
}

} // namespace margelo::nitro::rnduckdb
