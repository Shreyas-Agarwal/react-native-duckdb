#include "HybridPreparedStatement.hpp"
#include "background.hpp"

namespace margelo::nitro::rnduckdb {

// These also run on background threads, so they get the DuckDB statement and not the
// HybridPreparedStatement, which finalize() or the garbage collector may take away.
namespace {

std::shared_ptr<HybridQueryResultSpec> runStatement(
    duckdb::PreparedStatement& stmt,
    const std::optional<std::vector<DuckDBValue>>& params) {
  if (params && !params->empty()) {
    auto values = toValues(*params);
    auto result = stmt.Execute(values, false);
    if (result->HasError()) {
      throw std::runtime_error("[DuckDB] " + result->GetError());
    }
    return std::make_shared<HybridQueryResult>(std::move(result));
  }

  // No params — execute with empty values
  duckdb::vector<duckdb::Value> empty;
  auto result = stmt.Execute(empty, false);
  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }
  return std::make_shared<HybridQueryResult>(std::move(result));
}

std::shared_ptr<HybridQueryResultSpec> runNamedStatement(
    duckdb::PreparedStatement& stmt,
    const std::unordered_map<std::string, DuckDBValue>& params) {
  auto namedValues = toNamedValues(params);
  auto result = stmt.Execute(namedValues, false);
  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }
  return std::make_shared<HybridQueryResult>(std::move(result));
}

} // namespace

void HybridPreparedStatement::ensureNotFinalized() {
  if (_finalized) {
    throw std::runtime_error("[DuckDB] PreparedStatement is finalized");
  }
}

std::shared_ptr<HybridQueryResultSpec> HybridPreparedStatement::executeSync(
    const std::optional<std::vector<DuckDBValue>>& params) {
  ensureNotFinalized();
  return runStatement(*_stmt, params);
}

std::shared_ptr<Promise<std::shared_ptr<HybridQueryResultSpec>>> HybridPreparedStatement::execute(
    const std::optional<std::vector<DuckDBValue>>& params) {
  ensureNotFinalized();
  auto copiedParams = copyParamsForBackground(params);
  return runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
    _stmt, [copiedParams](duckdb::PreparedStatement& stmt) -> std::shared_ptr<HybridQueryResultSpec> {
      return runStatement(stmt, copiedParams);
    });
}

std::shared_ptr<HybridQueryResultSpec> HybridPreparedStatement::executeSyncNamed(
    const std::unordered_map<std::string, DuckDBValue>& params) {
  ensureNotFinalized();
  return runNamedStatement(*_stmt, params);
}

std::shared_ptr<Promise<std::shared_ptr<HybridQueryResultSpec>>> HybridPreparedStatement::executeNamed(
    const std::unordered_map<std::string, DuckDBValue>& params) {
  ensureNotFinalized();
  auto copiedParams = copyNamedParamsForBackground(params);
  return runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
    _stmt, [copiedParams = std::move(copiedParams)](duckdb::PreparedStatement& stmt) -> std::shared_ptr<HybridQueryResultSpec> {
      return runNamedStatement(stmt, copiedParams);
    });
}

void HybridPreparedStatement::finalize() {
  if (_finalized) return;
  _stmt.reset();
  _finalized = true;
}

size_t HybridPreparedStatement::getExternalMemorySize() noexcept {
  return _finalized ? 0 : 4096;
}

} // namespace margelo::nitro::rnduckdb
