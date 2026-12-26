#include "HybridDatabase.hpp"
#include "HybridPreparedStatement.hpp"
#include "HybridStreamingResult.hpp"
#include "HybridAppender.hpp"
#include "background.hpp"
#include "utils.hpp"

namespace margelo::nitro::rnduckdb {

std::atomic<uint64_t> HybridDatabase::_connectionIdCounter{0};

// --- Work on a connection ---
// These also run on background threads, so they get a connection and not the HybridDatabase.

namespace {

std::shared_ptr<HybridQueryResultSpec> runQuery(
    duckdb::Connection& con,
    const std::string& sql,
    const std::optional<std::vector<DuckDBValue>>& params) {
  if (params && !params->empty()) {
    auto prepared = con.Prepare(sql);
    if (prepared->HasError()) {
      throw std::runtime_error("[DuckDB] " + prepared->GetError());
    }
    auto values = toValues(*params);
    auto result = prepared->Execute(values, false);
    if (result->HasError()) {
      throw std::runtime_error("[DuckDB] " + result->GetError());
    }
    return std::make_shared<HybridQueryResult>(std::move(result));
  }

  auto result = con.Query(sql);
  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }
  return std::make_shared<HybridQueryResult>(std::move(result));
}

std::shared_ptr<HybridQueryResultSpec> runNamedQuery(
    duckdb::Connection& con,
    const std::string& sql,
    const std::unordered_map<std::string, DuckDBValue>& params) {
  auto prepared = con.Prepare(sql);
  if (prepared->HasError()) {
    throw std::runtime_error("[DuckDB] " + prepared->GetError());
  }
  auto namedValues = toNamedValues(params);
  auto result = prepared->Execute(namedValues, false);
  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }
  return std::make_shared<HybridQueryResult>(std::move(result));
}

std::unique_ptr<duckdb::QueryResult> runQueryWithProgress(
    duckdb::Connection& con,
    const std::string& sql,
    const std::optional<DuckDBParams>& params,
    const std::optional<std::function<void(double)>>& onProgress) {

  bool wasProgressEnabled = con.context->config.enable_progress_bar;
  if (onProgress && !wasProgressEnabled) {
    con.context->config.enable_progress_bar = true;
    con.context->config.print_progress_bar = false;
  }

  std::unique_ptr<duckdb::PendingQueryResult> pending;
  if (params && !params->empty()) {
    auto prepared = con.Prepare(sql);
    if (prepared->HasError()) {
      throw std::runtime_error("[DuckDB] " + prepared->GetError());
    }
    auto values = toValues(*params);
    pending = prepared->PendingQuery(values, false);
  } else {
    pending = con.PendingQuery(sql, false);
  }

  if (pending->HasError()) {
    throw std::runtime_error("[DuckDB] " + pending->GetError());
  }

  duckdb::PendingExecutionResult status;
  int lastPctInt = -1;
  while (!duckdb::PendingQueryResult::IsResultReady(
             status = pending->ExecuteTask())) {
    if (status == duckdb::PendingExecutionResult::EXECUTION_ERROR) {
      break;
    }
    if (status == duckdb::PendingExecutionResult::BLOCKED) {
      pending->WaitForTask();
    }
    if (onProgress) {
      double pct = con.GetQueryProgress();
      int pctInt = static_cast<int>(pct);
      if (pct >= 0 && pctInt != lastPctInt) {
        (*onProgress)(pct);
        lastPctInt = pctInt;
      }
    }
  }

  auto result = pending->Execute();

  if (onProgress && !wasProgressEnabled) {
    con.context->config.enable_progress_bar = false;
  }

  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }

  return result;
}

std::unique_ptr<duckdb::QueryResult> runNamedQueryWithProgress(
    duckdb::Connection& con,
    const std::string& sql,
    const DuckDBNamedParams& params,
    const std::optional<std::function<void(double)>>& onProgress) {

  bool wasProgressEnabled = con.context->config.enable_progress_bar;
  if (onProgress && !wasProgressEnabled) {
    con.context->config.enable_progress_bar = true;
    con.context->config.print_progress_bar = false;
  }

  auto prepared = con.Prepare(sql);
  if (prepared->HasError()) {
    throw std::runtime_error("[DuckDB] " + prepared->GetError());
  }
  auto namedValues = toNamedValues(params);
  auto pending = prepared->PendingQuery(namedValues, false);

  if (pending->HasError()) {
    throw std::runtime_error("[DuckDB] " + pending->GetError());
  }

  duckdb::PendingExecutionResult status;
  int lastPctInt = -1;
  while (!duckdb::PendingQueryResult::IsResultReady(
             status = pending->ExecuteTask())) {
    if (status == duckdb::PendingExecutionResult::EXECUTION_ERROR) {
      break;
    }
    if (status == duckdb::PendingExecutionResult::BLOCKED) {
      pending->WaitForTask();
    }
    if (onProgress) {
      double pct = con.GetQueryProgress();
      int pctInt = static_cast<int>(pct);
      if (pct >= 0 && pctInt != lastPctInt) {
        (*onProgress)(pct);
        lastPctInt = pctInt;
      }
    }
  }

  auto result = pending->Execute();

  if (onProgress && !wasProgressEnabled) {
    con.context->config.enable_progress_bar = false;
  }

  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }

  return result;
}

BatchResult runBatch(duckdb::Connection& con, const std::vector<BatchCommand>& commands) {
  auto beginResult = con.Query("BEGIN TRANSACTION");
  if (beginResult->HasError()) {
    throw std::runtime_error("[DuckDB] " + beginResult->GetError());
  }

  double totalRowsAffected = 0;

  for (const auto& cmd : commands) {
    if (cmd.params && !cmd.params->empty()) {
      auto prepared = con.Prepare(cmd.query);
      if (prepared->HasError()) {
        con.Query("ROLLBACK");
        throw std::runtime_error("[DuckDB] " + prepared->GetError());
      }
      auto values = toValues(*cmd.params);
      auto queryResult = prepared->Execute(values, false);
      if (queryResult->HasError()) {
        con.Query("ROLLBACK");
        throw std::runtime_error("[DuckDB] " + queryResult->GetError());
      }
      auto& result = queryResult->Cast<duckdb::MaterializedQueryResult>();
      if (result.ColumnCount() == 1 && result.names[0] == "Count") {
        totalRowsAffected += result.GetValue(0, 0).GetValue<int64_t>();
      }
    } else {
      auto result = con.Query(cmd.query);
      if (result->HasError()) {
        con.Query("ROLLBACK");
        throw std::runtime_error("[DuckDB] " + result->GetError());
      }
      if (result->ColumnCount() == 1 && result->names[0] == "Count") {
        totalRowsAffected += result->GetValue(0, 0).GetValue<int64_t>();
      }
    }
  }

  auto commitResult = con.Query("COMMIT");
  if (commitResult->HasError()) {
    con.Query("ROLLBACK");
    throw std::runtime_error("[DuckDB] " + commitResult->GetError());
  }

  return BatchResult(totalRowsAffected);
}

} // namespace

bool HybridDatabase::getIsOpen() {
  return _isOpen;
}

void HybridDatabase::close(const std::optional<CloseOptions>& options) {
  if (!_isOpen) return;

  bool force = options && options->force && *options->force;

  if (_isPrimary) {
    auto openCount = _tracker->count();
    if (openCount > 0 && !force) {
      throw std::runtime_error(
        "[DuckDB] Cannot close database: " + std::to_string(openCount) +
        " connection(s) still open. Use close({ force: true }) to force.");
    }
    if (openCount > 0 && force) {
      _tracker->closeAll();
    }
  }

  if (!_isPrimary && _tracker) {
    _tracker->remove(_id);
  }

  _con.reset();
  if (_isPrimary) {
    _db.reset();
  }
  _isOpen = false;
}

void HybridDatabase::ensureOpen() {
  if (!_isOpen) {
    throw std::runtime_error("[DuckDB] Database is closed");
  }
}

void HybridDatabase::ensurePrimary(const char* method) {
  if (!_isPrimary) {
    throw std::runtime_error(
      std::string("[DuckDB] ") + method + " can only be called on the primary database, not on a connection");
  }
}

size_t HybridDatabase::getExternalMemorySize() noexcept {
  return _isOpen ? (256 * 1024 * 1024) : 0;
}

// --- Query execution ---

std::shared_ptr<HybridQueryResultSpec> HybridDatabase::executeSync(
    const std::string& sql,
    const std::optional<std::vector<DuckDBValue>>& params) {
  ensureOpen();
  return runQuery(*_con, sql, params);
}

std::shared_ptr<Promise<std::shared_ptr<HybridQueryResultSpec>>> HybridDatabase::execute(
    const std::string& sql,
    const std::optional<std::vector<DuckDBValue>>& params,
    const std::optional<ExecuteOptions>& options) {
  ensureOpen();
  auto copiedParams = copyParamsForBackground(params);

  std::optional<std::function<void(double)>> onProgress;
  if (options && options->onProgress.has_value()) {
    onProgress = options->onProgress;
  } else if (_progressCallback.has_value()) {
    onProgress = _progressCallback;
  }

  if (onProgress) {
    return runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
      _con, [sql, copiedParams, onProgress](duckdb::Connection& con) -> std::shared_ptr<HybridQueryResultSpec> {
        auto result = runQueryWithProgress(con, sql, copiedParams, onProgress);
        return std::make_shared<HybridQueryResult>(std::move(result));
      });
  }

  return runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
    _con, [sql, copiedParams](duckdb::Connection& con) -> std::shared_ptr<HybridQueryResultSpec> {
      return runQuery(con, sql, copiedParams);
    });
}

std::shared_ptr<HybridPreparedStatementSpec> HybridDatabase::prepare(
    const std::string& sql) {
  ensureOpen();
  auto stmt = _con->Prepare(sql);
  if (stmt->HasError()) {
    throw std::runtime_error("[DuckDB] " + stmt->GetError());
  }
  return std::make_shared<HybridPreparedStatement>(std::move(stmt));
}

// --- Query cancellation ---

void HybridDatabase::cancel() {
  ensureOpen();
  _con->Interrupt();
}

// --- Profiling ---

std::string HybridDatabase::getProfilingInfo() {
  ensureOpen();
  auto &config = duckdb::ClientConfig::GetConfig(*_con->context);
  if (!config.enable_profiler) {
    throw std::runtime_error(
        "[DuckDB] Profiling is not enabled. Run: PRAGMA enable_profiling = 'json'");
  }
  return _con->GetProfilingInformation(duckdb::ProfilerPrintFormat::JSON);
}

// --- Progress callbacks ---

void HybridDatabase::setProgressCallback(const std::function<void(double)>& callback) {
  ensureOpen();
  _progressCallback = callback;
  _con->context->config.enable_progress_bar = true;
  _con->context->config.print_progress_bar = false;
}

void HybridDatabase::removeProgressCallback() {
  ensureOpen();
  _progressCallback = std::nullopt;
  _con->context->config.enable_progress_bar = false;
}

// --- Named parameter execution ---

std::shared_ptr<HybridQueryResultSpec> HybridDatabase::executeSyncNamed(
    const std::string& sql,
    const std::unordered_map<std::string, DuckDBValue>& params) {
  ensureOpen();
  return runNamedQuery(*_con, sql, params);
}

std::shared_ptr<Promise<std::shared_ptr<HybridQueryResultSpec>>> HybridDatabase::executeNamed(
    const std::string& sql,
    const std::unordered_map<std::string, DuckDBValue>& params,
    const std::optional<ExecuteOptions>& options) {
  ensureOpen();
  auto copiedParams = copyNamedParamsForBackground(params);

  std::optional<std::function<void(double)>> onProgress;
  if (options && options->onProgress.has_value()) {
    onProgress = options->onProgress;
  } else if (_progressCallback.has_value()) {
    onProgress = _progressCallback;
  }

  if (onProgress) {
    return runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
      _con, [sql, copiedParams = std::move(copiedParams), onProgress](duckdb::Connection& con) -> std::shared_ptr<HybridQueryResultSpec> {
        auto result = runNamedQueryWithProgress(con, sql, copiedParams, onProgress);
        return std::make_shared<HybridQueryResult>(std::move(result));
      });
  }

  return runInBackground<std::shared_ptr<HybridQueryResultSpec>>(
    _con, [sql, copiedParams = std::move(copiedParams)](duckdb::Connection& con) -> std::shared_ptr<HybridQueryResultSpec> {
      return runNamedQuery(con, sql, copiedParams);
    });
}

// --- Connection management ---

std::shared_ptr<HybridDatabaseSpec> HybridDatabase::connect() {
  ensureOpen();
  ensurePrimary("connect()");

  auto id = "conn_" + std::to_string(_connectionIdCounter.fetch_add(1));
  auto con = std::make_shared<duckdb::Connection>(*_db);

  auto child = std::make_shared<HybridDatabase>(_db, std::move(con), id, _tracker, _docPath);
  _tracker->add(id, child);

  return child;
}

ConnectionInfo HybridDatabase::connections() {
  ensureOpen();
  ensurePrimary("connections()");

  auto ids = _tracker->list();
  return ConnectionInfo(static_cast<double>(ids.size()), std::move(ids));
}

void HybridDatabase::closeConnections() {
  ensureOpen();
  ensurePrimary("closeConnections()");

  _tracker->closeAll();
}

// ConnectionTracker::closeAll — closes all tracked connections
void ConnectionTracker::closeAll() {
  // Collect the connections under lock, then close them outside it, because
  // close() calls remove(), which also locks.
  std::vector<std::shared_ptr<HybridDatabase>> toClose;
  {
    std::lock_guard<std::mutex> lk(mtx);
    toClose.reserve(connections.size());
    for (const auto& [_, conn] : connections) {
      // Empty if the garbage collector is destroying it right now, which closes it too.
      if (auto open = conn.lock()) toClose.push_back(std::move(open));
    }
  }
  for (const auto& conn : toClose) {
    conn->close(std::nullopt);
  }
}

// --- Streaming ---

std::shared_ptr<Promise<std::shared_ptr<HybridStreamingResultSpec>>> HybridDatabase::stream(
    const std::string& sql,
    const std::optional<std::vector<DuckDBValue>>& params,
    const std::optional<ExecuteOptions>& options) {
  ensureOpen();
  auto copiedParams = copyParamsForBackground(params);

  std::optional<std::function<void(double)>> onProgress;
  if (options && options->onProgress.has_value()) {
    onProgress = options->onProgress;
  } else if (_progressCallback.has_value()) {
    onProgress = _progressCallback;
  }

  return runInBackground<std::shared_ptr<HybridStreamingResultSpec>>(
    _db, [sql, copiedParams, onProgress](duckdb::DuckDB& db) -> std::shared_ptr<HybridStreamingResultSpec> {
      auto streamCon = std::make_unique<duckdb::Connection>(db);

      if (onProgress) {
        streamCon->context->config.enable_progress_bar = true;
        streamCon->context->config.print_progress_bar = false;

        std::unique_ptr<duckdb::PendingQueryResult> pending;
        if (copiedParams && !copiedParams->empty()) {
          auto prepared = streamCon->Prepare(sql);
          if (prepared->HasError()) {
            throw std::runtime_error("[DuckDB] " + prepared->GetError());
          }
          auto values = toValues(*copiedParams);
          pending = prepared->PendingQuery(values, true);
        } else {
          pending = streamCon->PendingQuery(sql, true);
        }

        if (pending->HasError()) {
          throw std::runtime_error("[DuckDB] " + pending->GetError());
        }

        duckdb::PendingExecutionResult status;
        int lastPctInt = -1;
        while (!duckdb::PendingQueryResult::IsResultReady(
                   status = pending->ExecuteTask())) {
          if (status == duckdb::PendingExecutionResult::EXECUTION_ERROR) {
            break;
          }
          if (status == duckdb::PendingExecutionResult::BLOCKED) {
            pending->WaitForTask();
          }
          double pct = streamCon->GetQueryProgress();
          int pctInt = static_cast<int>(pct);
          if (pct >= 0 && pctInt != lastPctInt) {
            (*onProgress)(pct);
            lastPctInt = pctInt;
          }
        }

        auto result = pending->Execute();
        if (result->HasError()) {
          throw std::runtime_error("[DuckDB] " + result->GetError());
        }

        return std::make_shared<HybridStreamingResult>(
          std::move(result), std::move(streamCon));
      }

      std::unique_ptr<duckdb::QueryResult> result;
      if (copiedParams && !copiedParams->empty()) {
        auto prepared = streamCon->Prepare(sql);
        if (prepared->HasError()) {
          throw std::runtime_error("[DuckDB] " + prepared->GetError());
        }
        auto values = toValues(*copiedParams);
        result = prepared->Execute(values, true);
      } else {
        result = streamCon->SendQuery(sql);
      }

      if (result->HasError()) {
        throw std::runtime_error("[DuckDB] " + result->GetError());
      }

      return std::make_shared<HybridStreamingResult>(
        std::move(result), std::move(streamCon));
    });
}

// --- Streaming (named params) ---

std::shared_ptr<Promise<std::shared_ptr<HybridStreamingResultSpec>>> HybridDatabase::streamNamed(
    const std::string& sql,
    const std::unordered_map<std::string, DuckDBValue>& params,
    const std::optional<ExecuteOptions>& options) {
  ensureOpen();
  auto copiedParams = copyNamedParamsForBackground(params);

  std::optional<std::function<void(double)>> onProgress;
  if (options && options->onProgress.has_value()) {
    onProgress = options->onProgress;
  } else if (_progressCallback.has_value()) {
    onProgress = _progressCallback;
  }

  return runInBackground<std::shared_ptr<HybridStreamingResultSpec>>(
    _db, [sql, copiedParams = std::move(copiedParams), onProgress](duckdb::DuckDB& db) -> std::shared_ptr<HybridStreamingResultSpec> {
      auto streamCon = std::make_unique<duckdb::Connection>(db);

      if (onProgress) {
        streamCon->context->config.enable_progress_bar = true;
        streamCon->context->config.print_progress_bar = false;

        auto prepared = streamCon->Prepare(sql);
        if (prepared->HasError()) {
          throw std::runtime_error("[DuckDB] " + prepared->GetError());
        }
        auto namedValues = toNamedValues(copiedParams);
        auto pending = prepared->PendingQuery(namedValues, true);

        if (pending->HasError()) {
          throw std::runtime_error("[DuckDB] " + pending->GetError());
        }

        duckdb::PendingExecutionResult status;
        int lastPctInt = -1;
        while (!duckdb::PendingQueryResult::IsResultReady(
                   status = pending->ExecuteTask())) {
          if (status == duckdb::PendingExecutionResult::EXECUTION_ERROR) {
            break;
          }
          if (status == duckdb::PendingExecutionResult::BLOCKED) {
            pending->WaitForTask();
          }
          double pct = streamCon->GetQueryProgress();
          int pctInt = static_cast<int>(pct);
          if (pct >= 0 && pctInt != lastPctInt) {
            (*onProgress)(pct);
            lastPctInt = pctInt;
          }
        }

        auto result = pending->Execute();
        if (result->HasError()) {
          throw std::runtime_error("[DuckDB] " + result->GetError());
        }

        return std::make_shared<HybridStreamingResult>(
          std::move(result), std::move(streamCon));
      }

      auto prepared = streamCon->Prepare(sql);
      if (prepared->HasError()) {
        throw std::runtime_error("[DuckDB] " + prepared->GetError());
      }
      auto namedValues = toNamedValues(copiedParams);
      auto result = prepared->Execute(namedValues, true);

      if (result->HasError()) {
        throw std::runtime_error("[DuckDB] " + result->GetError());
      }

      return std::make_shared<HybridStreamingResult>(
        std::move(result), std::move(streamCon));
    });
}

// --- Appender ---

std::shared_ptr<HybridAppenderSpec> HybridDatabase::createAppender(
    const std::string& table,
    const std::optional<AppenderOptions>& options) {
  ensureOpen();
  std::optional<double> flushEvery;
  if (options && options->flushEvery) {
    flushEvery = *options->flushEvery;
  }
  return std::make_shared<HybridAppender>(*_con, table, flushEvery);
}

// --- ATTACH/DETACH ---

void HybridDatabase::attach(const std::string& path, const std::string& alias,
                             const std::optional<AttachOptions>& options) {
  ensureOpen();

  auto resolvedPath = resolvePath(_docPath, path);

  std::string sql = "ATTACH '" + resolvedPath + "' AS " + alias;

  // Build options list
  std::vector<std::string> opts;
  if (options) {
    if (options->readOnly && *options->readOnly) {
      opts.push_back("READ_ONLY");
    }
    if (options->type && !options->type->empty()) {
      opts.push_back("TYPE " + *options->type);
    }
  }

  if (!opts.empty()) {
    sql += " (";
    for (size_t i = 0; i < opts.size(); i++) {
      if (i > 0) sql += ", ";
      sql += opts[i];
    }
    sql += ")";
  }

  auto result = _con->Query(sql);
  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }
}

void HybridDatabase::detach(const std::string& alias) {
  ensureOpen();

  auto result = _con->Query("DETACH " + alias);
  if (result->HasError()) {
    throw std::runtime_error("[DuckDB] " + result->GetError());
  }
}

// --- Batch execution ---

BatchResult HybridDatabase::executeBatchSync(const std::vector<BatchCommand>& commands) {
  ensureOpen();
  return runBatch(*_con, commands);
}

std::shared_ptr<Promise<BatchResult>> HybridDatabase::executeBatch(
    const std::vector<BatchCommand>& commands) {
  ensureOpen();

  // Deep-copy commands for background thread safety
  std::vector<BatchCommand> copiedCommands;
  copiedCommands.reserve(commands.size());
  for (const auto& cmd : commands) {
    auto copiedParams = copyParamsForBackground(cmd.params);
    copiedCommands.push_back(BatchCommand(cmd.query, std::move(copiedParams)));
  }

  return runInBackground<BatchResult>(
    _con, [copiedCommands = std::move(copiedCommands)](duckdb::Connection& con) -> BatchResult {
      return runBatch(con, copiedCommands);
    });
}

} // namespace margelo::nitro::rnduckdb
