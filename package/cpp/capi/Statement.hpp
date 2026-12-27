#pragma once

#include "Connection.hpp"
#include "Result.hpp"
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_map>

namespace margelo::nitro::rnduckdb::capi {

// A query that has started, but has not run yet.
class PendingResult {
public:
  ~PendingResult() { duckdb_destroy_pending(&_handle); }

  PendingResult(const PendingResult&) = delete;
  PendingResult& operator=(const PendingResult&) = delete;

  // Runs a small part of the query, to do something else in between. Returns false once there is
  // nothing left to run, and then finish() has the result.
  bool runPart();

  // Runs what is left, and returns the result. Can be called once.
  Result finish();

private:
  friend class Statement;
  PendingResult() = default;
  // Takes over what DuckDB returned, and throws if it is an error.
  PendingResult(duckdb_state state, duckdb_pending_result handle);

  [[noreturn]] void throwError() const;

  duckdb_pending_result _handle = nullptr;
};

// One SQL statement that DuckDB has prepared. It can run several times.
class Statement {
public:
  Statement(const Connection& connection, const std::string& sql);
  ~Statement() { duckdb_destroy_prepare(&_handle); }

  Statement(Statement&& other) noexcept;
  Statement(const Statement&) = delete;
  Statement& operator=(const Statement&) = delete;

  size_t parameterCount() const { return _parameters.size(); }

  // The number of a parameter, for bind(). The first ? has the name "1". Ignores case.
  std::optional<idx_t> findParameter(std::string name) const;

  void clearParameters() { duckdb_clear_bindings(_handle); }
  void bindNull(idx_t parameter);
  void bind(idx_t parameter, bool value);
  void bind(idx_t parameter, int64_t value);
  void bind(idx_t parameter, uint64_t value);
  void bind(idx_t parameter, double value);
  void bind(idx_t parameter, const std::string& value);
  void bindBlob(idx_t parameter, const uint8_t* data, size_t size);

  // Gets the statement ready to run. DuckDB forgets an earlier interrupt here, and not later.
  PendingResult start();

  // The same, but the result then hands over its rows while the query is still running.
  PendingResult startStreaming();

private:
  friend class Script;
  Statement() = default;

  // After DuckDB has filled in the handle. Throws if that failed.
  void finishPreparing(duckdb_state state);
  void checkBound(duckdb_state state, idx_t parameter) const;

  duckdb_prepared_statement _handle = nullptr;
  // Numbers by name, in lower case.
  std::unordered_map<std::string, idx_t> _parameters;
};

// SQL text with any number of statements.
class Script {
public:
  // How many statements DuckDB makes of the text, or nothing if there is a syntax error.
  static std::optional<size_t> count(const Connection& connection, const std::string& sql);

  // Only checks the syntax. The connection has to exist for as long as the script.
  Script(const Connection& connection, const std::string& sql);
  ~Script() { duckdb_destroy_extracted(&_handle); }

  Script(const Script&) = delete;
  Script& operator=(const Script&) = delete;

  size_t size() const { return _size; }

  // Can be called once per statement. A statement may need what the ones before it create, so
  // prepare each one only when it is about to run.
  Statement prepare(size_t index);

private:
  explicit Script(const Connection& connection) : _connection(connection) {}

  const Connection& _connection;
  duckdb_extracted_statements _handle = nullptr;
  size_t _size = 0;
};

} // namespace margelo::nitro::rnduckdb::capi
