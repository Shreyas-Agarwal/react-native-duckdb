#include "Appender.hpp"
#include <stdexcept>

namespace margelo::nitro::rnduckdb::capi {

namespace {

// DuckDB's name for a kind of error, as in the errors of queries. The appender only gives a number.
const char* nameOf(duckdb_error_type type) {
  switch (type) {
    case DUCKDB_ERROR_OUT_OF_RANGE: return "Out of Range";
    case DUCKDB_ERROR_CONVERSION: return "Conversion";
    case DUCKDB_ERROR_MISMATCH_TYPE: return "Mismatch Type";
    case DUCKDB_ERROR_INVALID_TYPE: return "Invalid type";
    case DUCKDB_ERROR_SERIALIZATION: return "Serialization";
    case DUCKDB_ERROR_TRANSACTION: return "TransactionContext";
    case DUCKDB_ERROR_NOT_IMPLEMENTED: return "Not implemented";
    case DUCKDB_ERROR_CATALOG: return "Catalog";
    case DUCKDB_ERROR_BINDER: return "Binder";
    case DUCKDB_ERROR_CONSTRAINT: return "Constraint";
    case DUCKDB_ERROR_INDEX: return "Index";
    case DUCKDB_ERROR_CONNECTION: return "Connection";
    case DUCKDB_ERROR_IO: return "IO";
    case DUCKDB_ERROR_INTERRUPT: return "INTERRUPT";
    case DUCKDB_ERROR_FATAL: return "FATAL";
    case DUCKDB_ERROR_INTERNAL: return "INTERNAL";
    case DUCKDB_ERROR_INVALID_INPUT: return "Invalid Input";
    case DUCKDB_ERROR_OUT_OF_MEMORY: return "Out of Memory";
    case DUCKDB_ERROR_PERMISSION: return "Permission";
    case DUCKDB_ERROR_DEPENDENCY: return "Dependency";
    case DUCKDB_ERROR_SEQUENCE: return "Sequence";
    default: return nullptr;
  }
}

} // namespace

// The public constructor first calls an empty one. After that, the object counts as constructed, so
// its destructor releases the handle if the rest throws.
Appender::Appender(const Connection& connection, const std::string& table) : Appender() {
  check(duckdb_appender_create(connection.handle(), nullptr, table.c_str(), &_handle));
  auto count = duckdb_appender_column_count(_handle);
  for (idx_t i = 0; i < count; i++) {
    auto type = duckdb_appender_column_type(_handle, i);
    _isText.push_back(duckdb_get_type_id(type) == DUCKDB_TYPE_VARCHAR);
    duckdb_destroy_logical_type(&type);
  }
}

Appender::~Appender() {
  // DuckDB always writes the rows it still has when an appender is destroyed, also those that it
  // could not write before. It does not do so in the middle of a row, so start one.
  // Without columns, creating the appender failed.
  if (!_isText.empty() && _column == 0) duckdb_append_null(_handle);
  duckdb_appender_destroy(&_handle);
}

void Appender::check(duckdb_state state) const {
  if (state == DuckDBSuccess) return;
  auto error = duckdb_appender_error_data(_handle);
  auto* name = nameOf(duckdb_error_data_error_type(error));
  auto* text = duckdb_error_data_message(error);
  std::string message = "[DuckDB] ";
  if (name) message += std::string(name) + " Error: ";
  message += text && *text ? text : "Cannot append to the table";
  duckdb_destroy_error_data(&error);
  throw std::runtime_error(message);
}

void Appender::checkAdded(duckdb_state state) {
  check(state);
  _column++;
}

void Appender::addNull() { checkAdded(duckdb_append_null(_handle)); }
void Appender::add(bool value) { checkAdded(duckdb_append_bool(_handle, value)); }
void Appender::add(int64_t value) { checkAdded(duckdb_append_int64(_handle, value)); }
void Appender::add(uint64_t value) { checkAdded(duckdb_append_uint64(_handle, value)); }
void Appender::add(double value) { checkAdded(duckdb_append_double(_handle, value)); }

void Appender::add(std::string_view value) {
  if (_column < _isText.size() && _isText[_column]) {
    checkAdded(duckdb_append_varchar_length(_handle, value.data(), value.size()));
    return;
  }
  // The function above is faster, but it ignores the time zone in text for a TIMESTAMPTZ, and it
  // cannot convert text to an INTERVAL.
  auto text = duckdb_create_varchar_length(value.data(), value.size());
  auto state = duckdb_append_value(_handle, text);
  duckdb_destroy_value(&text);
  checkAdded(state);
}

void Appender::addBlob(const uint8_t* data, size_t size) {
  checkAdded(duckdb_append_blob(_handle, data, size));
}

void Appender::endRow() {
  check(duckdb_appender_end_row(_handle));
  _column = 0;
  _rowCount++;
}

void Appender::flush() {
  check(duckdb_appender_flush(_handle));
  _rowCount = 0;
}

} // namespace margelo::nitro::rnduckdb::capi
