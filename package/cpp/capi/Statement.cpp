#include "Statement.hpp"
#include <chrono>
#include <stdexcept>
#include <thread>
#include <utility>

// The public constructors here first call an empty one. After that, the object counts as
// constructed, so its destructor releases the handle if the rest throws.
namespace margelo::nitro::rnduckdb::capi {

namespace {

[[noreturn]] void throwMessage(const char* message, const char* otherwise) {
  throw std::runtime_error(std::string("[DuckDB] ") + (message ? message : otherwise));
}

// Only ASCII letters, like DuckDB.
std::string toLower(std::string text) {
  for (char& c : text) {
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  }
  return text;
}

} // namespace

// --- PendingResult ---

PendingResult::PendingResult(duckdb_state state, duckdb_pending_result handle) : PendingResult() {
  _handle = handle;
  if (state != DuckDBSuccess) throwError();
}

void PendingResult::throwError() const {
  throwMessage(duckdb_pending_error(_handle), "Cannot run the statement");
}

bool PendingResult::runPart() {
  switch (duckdb_pending_execute_task(_handle)) {
    case DUCKDB_PENDING_RESULT_READY:
      return false;
    case DUCKDB_PENDING_ERROR:
      throwError();
    case DUCKDB_PENDING_NO_TASKS_AVAILABLE:
      // DuckDB's own threads do the rest. The C API has no function to wait for them.
      std::this_thread::sleep_for(std::chrono::milliseconds(1));
      return true;
    default:
      return true;
  }
}

Result PendingResult::finish() {
  duckdb_result result{};
  auto state = duckdb_execute_pending(_handle, &result);
  return Result::checked(state, result);
}

// --- Statement ---

Statement::Statement(const Connection& connection, const std::string& sql) : Statement() {
  finishPreparing(duckdb_prepare(connection.handle(), sql.c_str(), &_handle));
}

void Statement::finishPreparing(duckdb_state state) {
  if (state != DuckDBSuccess) {
    throwMessage(duckdb_prepare_error(_handle), "Cannot prepare the statement");
  }
  auto count = duckdb_nparams(_handle);
  for (idx_t i = 1; i <= count; i++) {
    // Has to be released, although it is const.
    auto* name = duckdb_parameter_name(_handle, i);
    if (!name) {
      // The C API cannot give a value to $2 if there is no $1.
      throwMessage("The parameters skip a number. Use $1, $2 and so on, without gaps.", "");
    }
    _parameters.emplace(toLower(name), i);
    duckdb_free(const_cast<char*>(name));
  }
}

Statement::Statement(Statement&& other) noexcept
    : _handle(std::exchange(other._handle, nullptr)),
      _parameters(std::move(other._parameters)) {}

std::optional<idx_t> Statement::findParameter(std::string name) const {
  auto found = _parameters.find(toLower(std::move(name)));
  if (found == _parameters.end()) return std::nullopt;
  return found->second;
}

void Statement::checkBound(duckdb_state state, idx_t parameter) const {
  if (state == DuckDBSuccess) return;
  throw std::runtime_error(
    "[DuckDB] Cannot use the value of parameter " + std::to_string(parameter));
}

void Statement::bindNull(idx_t parameter) {
  checkBound(duckdb_bind_null(_handle, parameter), parameter);
}

void Statement::bind(idx_t parameter, bool value) {
  checkBound(duckdb_bind_boolean(_handle, parameter, value), parameter);
}

void Statement::bind(idx_t parameter, int64_t value) {
  checkBound(duckdb_bind_int64(_handle, parameter, value), parameter);
}

void Statement::bind(idx_t parameter, uint64_t value) {
  checkBound(duckdb_bind_uint64(_handle, parameter, value), parameter);
}

void Statement::bind(idx_t parameter, double value) {
  checkBound(duckdb_bind_double(_handle, parameter, value), parameter);
}

void Statement::bind(idx_t parameter, const std::string& value) {
  checkBound(duckdb_bind_varchar_length(_handle, parameter, value.data(), value.size()), parameter);
}

void Statement::bindBlob(idx_t parameter, const uint8_t* data, size_t size) {
  checkBound(duckdb_bind_blob(_handle, parameter, data, size), parameter);
}

PendingResult Statement::start() {
  duckdb_pending_result pending = nullptr;
  auto state = duckdb_pending_prepared(_handle, &pending);
  return PendingResult(state, pending);
}

// --- Script ---

std::optional<size_t> Script::count(const Connection& connection, const std::string& sql) {
  Script script(connection);
  script._size = duckdb_extract_statements(connection.handle(), sql.c_str(), &script._handle);
  if (duckdb_extract_statements_error(script._handle)) return std::nullopt;
  return script._size;
}

Script::Script(const Connection& connection, const std::string& sql) : Script(connection) {
  _size = duckdb_extract_statements(connection.handle(), sql.c_str(), &_handle);
  if (auto* error = duckdb_extract_statements_error(_handle)) throwMessage(error, "");
}

Statement Script::prepare(size_t index) {
  Statement statement;
  statement.finishPreparing(
    duckdb_prepare_extracted_statement(_connection.handle(), _handle, index, &statement._handle));
  return statement;
}

} // namespace margelo::nitro::rnduckdb::capi
