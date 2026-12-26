#include "HybridPreparedStatement.hpp"
#include "queries.hpp"

namespace margelo::nitro::rnduckdb {

void HybridPreparedStatement::ensureNotFinalized() {
  if (_finalized) {
    throw std::runtime_error("[DuckDB] PreparedStatement is finalized");
  }
}

std::shared_ptr<HybridQueryResultSpec> HybridPreparedStatement::executeSync(
    const std::optional<std::vector<DuckDBValue>>& params) {
  ensureNotFinalized();
  return _con->run([&](const auto& turn) -> std::shared_ptr<HybridQueryResultSpec> {
    return std::make_shared<HybridQueryResult>(runStatement(turn, *_stmt, params));
  });
}

std::shared_ptr<Promise<std::shared_ptr<HybridQueryResultSpec>>> HybridPreparedStatement::execute(
    const std::optional<std::vector<DuckDBValue>>& params) {
  ensureNotFinalized();
  auto copiedParams = copyParamsForBackground(params);
  return QueuedConnection::runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
    _con, [stmt = _stmt, copiedParams](const QueuedConnection::Turn& turn) {
      return std::make_shared<HybridQueryResult>(runStatement(turn, *stmt, copiedParams));
    });
}

std::shared_ptr<HybridQueryResultSpec> HybridPreparedStatement::executeSyncNamed(
    const std::unordered_map<std::string, DuckDBValue>& params) {
  ensureNotFinalized();
  return _con->run([&](const auto& turn) -> std::shared_ptr<HybridQueryResultSpec> {
    return std::make_shared<HybridQueryResult>(runNamedStatement(turn, *_stmt, params));
  });
}

std::shared_ptr<Promise<std::shared_ptr<HybridQueryResultSpec>>> HybridPreparedStatement::executeNamed(
    const std::unordered_map<std::string, DuckDBValue>& params) {
  ensureNotFinalized();
  auto copiedParams = copyNamedParamsForBackground(params);
  return QueuedConnection::runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
    _con, [stmt = _stmt, copiedParams = std::move(copiedParams)](const QueuedConnection::Turn& turn) {
      return std::make_shared<HybridQueryResult>(runNamedStatement(turn, *stmt, copiedParams));
    });
}

void HybridPreparedStatement::finalize() {
  if (_finalized) return;
  _stmt.reset();
  _con.reset();
  _finalized = true;
}

size_t HybridPreparedStatement::getExternalMemorySize() noexcept {
  return _finalized ? 0 : 4096;
}

} // namespace margelo::nitro::rnduckdb
