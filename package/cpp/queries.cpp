#include "queries.hpp"
#include "capi/cppConnection.hpp"
#include <stdexcept>

namespace margelo::nitro::rnduckdb {

namespace {

template <typename T>
std::unique_ptr<T> checked(std::unique_ptr<T> result) {
  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }
  return result;
}

// Runs a query in its turn, so that cancel() can stop it.
std::unique_ptr<duckdb::QueryResult> runPendingInTurn(
    const QueuedConnection::Turn& turn,
    std::unique_ptr<duckdb::PendingQueryResult> pending,
    const OnProgress& onProgress) {
  // Creating the pending query made DuckDB forget an earlier interrupt. Running it does not, so
  // from here on cancel() reaches the query by itself.
  if (turn.isCancelled()) turn.con.interrupt();
  return runPending(turn.con, std::move(pending), onProgress);
}

} // namespace

std::unique_ptr<duckdb::QueryResult> runPending(
    capi::Connection& con,
    std::unique_ptr<duckdb::PendingQueryResult> pending,
    const OnProgress& onProgress) {
  pending = checked(std::move(pending));

  if (onProgress) {
    duckdb::PendingExecutionResult status;
    int lastPctInt = -1;
    while (!duckdb::PendingQueryResult::IsResultReady(status = pending->ExecuteTask())) {
      if (status == duckdb::PendingExecutionResult::BLOCKED) {
        pending->WaitForTask();
      }
      double pct = con.progress();
      int pctInt = static_cast<int>(pct);
      if (pct >= 0 && pctInt != lastPctInt) {
        (*onProgress)(pct);
        lastPctInt = pctInt;
      }
    }
  }

  return checked<duckdb::QueryResult>(pending->Execute());
}

std::unique_ptr<duckdb::QueryResult> runQuery(
    const QueuedConnection::Turn& turn,
    const std::string& sql,
    const std::optional<DuckDBParams>& params,
    const OnProgress& onProgress) {
  auto& con = cppConnection(turn.con);

  if (params && !params->empty()) {
    auto statement = checked(con.Prepare(sql));
    auto values = toValues(*params);
    return runPendingInTurn(turn, statement->PendingQuery(values, false), onProgress);
  }

  duckdb::vector<duckdb::unique_ptr<duckdb::SQLStatement>> statements;
  try {
    statements = con.ExtractStatements(sql);
  } catch (const std::exception& e) {
    throw std::runtime_error("[DuckDB] " + duckdb::ErrorData(e).Message());
  }
  if (statements.empty()) {
    // Only spaces or comments. DuckDB has an empty result for that.
    return checked<duckdb::QueryResult>(con.Query(sql));
  }

  // With several statements, the result is that of the first one that returns rows.
  std::unique_ptr<duckdb::QueryResult> result;
  bool hasRows = false;
  for (auto& statement : statements) {
    turn.throwIfCancelled();
    auto pending = con.PendingQuery(std::move(statement), false);
    bool returnsRows = !pending->HasError() &&
      pending->properties.return_type == duckdb::StatementReturnType::QUERY_RESULT;
    auto current = runPendingInTurn(turn, std::move(pending), onProgress);
    if (!hasRows) {
      result = std::move(current);
      hasRows = returnsRows;
    }
  }
  return result;
}

std::unique_ptr<duckdb::QueryResult> runNamedQuery(
    const QueuedConnection::Turn& turn,
    const std::string& sql,
    const DuckDBNamedParams& params,
    const OnProgress& onProgress) {
  auto statement = checked(cppConnection(turn.con).Prepare(sql));
  auto values = toNamedValues(params);
  return runPendingInTurn(turn, statement->PendingQuery(values, false), onProgress);
}

std::unique_ptr<duckdb::QueryResult> runStatement(
    const QueuedConnection::Turn& turn,
    duckdb::PreparedStatement& statement,
    const std::optional<DuckDBParams>& params) {
  auto values = params ? toValues(*params) : duckdb::vector<duckdb::Value>();
  return runPendingInTurn(turn, statement.PendingQuery(values, false), std::nullopt);
}

std::unique_ptr<duckdb::QueryResult> runNamedStatement(
    const QueuedConnection::Turn& turn,
    duckdb::PreparedStatement& statement,
    const DuckDBNamedParams& params) {
  auto values = toNamedValues(params);
  return runPendingInTurn(turn, statement.PendingQuery(values, false), std::nullopt);
}

int64_t countChangedRows(duckdb::MaterializedQueryResult& result) {
  auto returns = result.properties.return_type;
  // DuckDB 1.4.4 marks CREATE TABLE ... AS as returning nothing, although it returns this number.
  bool isCreate = result.statement_type == duckdb::StatementType::CREATE_STATEMENT &&
    returns == duckdb::StatementReturnType::NOTHING;
  if (returns != duckdb::StatementReturnType::CHANGED_ROWS && !isCreate) return 0;
  // A plain CREATE TABLE has the column for it, but no row.
  if (result.RowCount() != 1 || result.ColumnCount() != 1) return 0;
  return result.GetValue(0, 0).GetValue<int64_t>();
}

BatchResult runBatch(const QueuedConnection::Turn& turn, const std::vector<BatchCommand>& commands) {
  // If one of these is interrupted halfway, the transaction stays open for the next call.
  auto runTransactionStep = [&](const char* sql) {
    return turn.runUninterrupted([&]() { return cppConnection(turn.con).Query(sql); });
  };

  checked(runTransactionStep("BEGIN TRANSACTION"));
  try {
    double rowsAffected = 0;
    for (const auto& command : commands) {
      turn.throwIfCancelled();
      auto queryResult = runQuery(turn, command.query, command.params);
      rowsAffected += countChangedRows(queryResult->Cast<duckdb::MaterializedQueryResult>());
    }
    turn.throwIfCancelled();
    checked(runTransactionStep("COMMIT"));
    return BatchResult(rowsAffected);
  } catch (...) {
    runTransactionStep("ROLLBACK");
    throw;
  }
}

} // namespace margelo::nitro::rnduckdb
