#include "queries.hpp"
#include <set>
#include <stdexcept>
#include <string_view>
#include <type_traits>

namespace margelo::nitro::rnduckdb {

namespace {

void bindValue(capi::Statement& statement, idx_t parameter, const DuckDBValue& value) {
  std::visit([&](const auto& v) {
    using T = std::decay_t<decltype(v)>;
    if constexpr (std::is_same_v<T, NullType>) {
      statement.bindNull(parameter);
    } else if constexpr (std::is_same_v<T, std::shared_ptr<ArrayBuffer>>) {
      statement.bindBlob(parameter, v->data(), v->size());
    } else {
      statement.bind(parameter, v);
    }
  }, value);
}

// Gives a statement its values. DuckDB reports the ones that are missing when the statement starts.
class ParameterBinder {
public:
  explicit ParameterBinder(capi::Statement& statement) : _statement(statement) {
    // From the last time the statement ran.
    statement.clearParameters();
  }

  void add(const std::string& name, const DuckDBValue& value) {
    _count++;
    if (auto parameter = _statement.findParameter(name)) {
      bindValue(_statement, *parameter, value);
    } else {
      _unknown.insert(name);
    }
  }

  // The C API does not know about values without a parameter. This is the error of DuckDB's C++ API,
  // which has a value missing as the error if there are not too many in total.
  void throwIfTooMany() const {
    if (_unknown.empty() || _count <= _statement.parameterCount()) return;
    std::string names;
    for (const auto& name : _unknown) names += (names.empty() ? "" : ", ") + name;
    throw std::runtime_error(
      "[DuckDB] Invalid Input Error: Parameter argument/count mismatch, identifiers of the excess parameters: " +
      names);
  }

private:
  capi::Statement& _statement;
  size_t _count = 0;
  std::set<std::string> _unknown;
};

void bindParameters(capi::Statement& statement, const DuckDBParams& params) {
  ParameterBinder binder(statement);
  // DuckDB's names for them are "1", "2" and so on.
  for (size_t i = 0; i < params.size(); i++) binder.add(std::to_string(i + 1), params[i]);
  binder.throwIfTooMany();
}

void bindParameters(capi::Statement& statement, const DuckDBNamedParams& params) {
  ParameterBinder binder(statement);
  for (const auto& [name, value] : params) binder.add(name, value);
  binder.throwIfTooMany();
}

// Runs a query that has started, and reports how far it is.
capi::Result finish(
    capi::Connection& con, capi::PendingResult& pending, const OnProgress& onProgress) {
  if (onProgress) {
    int lastPctInt = -1;
    while (pending.runPart()) {
      double pct = con.progress();
      int pctInt = static_cast<int>(pct);
      if (pct >= 0 && pctInt != lastPctInt) {
        (*onProgress)(pct);
        lastPctInt = pctInt;
      }
    }
  }
  return pending.finish();
}

// Runs a statement that has its parameters, so that cancel() can stop it.
capi::Result runInTurn(
    const QueuedConnection::Turn& turn, capi::Statement& statement, const OnProgress& onProgress) {
  auto pending = statement.start();
  // Starting the statement made DuckDB forget an earlier interrupt.
  if (turn.isCancelled()) turn.con.interrupt();
  return finish(turn.con, pending, onProgress);
}

// Runs the only statement of a script without preparing it first. That makes DuckDB plan it twice if
// it reads a file, and a CSV file on a server is then also downloaded twice.
capi::Result runInOneStep(
    const QueuedConnection::Turn& turn, capi::Script& script, const std::string& sql) {
  try {
    return turn.con.query(sql);
  } catch (const std::exception& e) {
    // The statement has parameters, so it did not run. Only a prepared statement knows their names,
    // so its error is the useful one.
    if (std::string_view(e.what()).ends_with("parameters, but none were supplied")) {
      script.prepare(0).start();
    }
    throw;
  }
}

// Whether the text itself has several statements. DuckDB can also make several out of one, such as
// for a PIVOT, which first has to find its columns.
bool hasSeveralStatements(const capi::Connection& con, const std::string& sql, size_t count) {
  // A semicolon separates statements if the text before it has some of them, but not all. If it is
  // in a string, the text before it has a syntax error. In a comment, it already has them all.
  for (auto end = sql.find(';'); end != std::string::npos; end = sql.find(';', end + 1)) {
    auto before = capi::Script::count(con, sql.substr(0, end));
    if (before && *before > 0 && *before < count) return true;
  }
  return false;
}

template <typename TParams>
capi::Result startAnyStream(
    capi::Connection& con,
    const std::string& sql,
    const TParams& params,
    const OnProgress& onProgress) {
  auto stream = [&](capi::Statement statement) {
    bindParameters(statement, params);
    auto pending = statement.startStreaming();
    return finish(con, pending, onProgress);
  };

  auto count = capi::Script::count(con, sql);
  if (count && *count > 1) {
    if (hasSeveralStatements(con, sql, *count)) {
      throw std::runtime_error(
        "[DuckDB] A stream can only run one statement. Use execute() to run several.");
    }
    // With parameters, it is not known which of the statements they belong to, so that is left to
    // the error below.
    if (params.empty()) {
      capi::Script script(con, sql);
      for (size_t i = 0; i + 1 < script.size(); i++) script.prepare(i).start().finish();
      return stream(script.prepare(script.size() - 1));
    }
  }
  // Only spaces or comments. DuckDB has an empty result for that.
  if (count && *count == 0 && params.empty()) return con.query(sql);
  return stream(capi::Statement(con, sql));
}

} // namespace

capi::Result runQuery(
    const QueuedConnection::Turn& turn,
    const std::string& sql,
    const std::optional<DuckDBParams>& params,
    const OnProgress& onProgress) {
  if (params && !params->empty()) {
    capi::Statement statement(turn.con, sql);
    bindParameters(statement, *params);
    return runInTurn(turn, statement, onProgress);
  }

  capi::Script script(turn.con, sql);
  // Only spaces or comments. DuckDB has an empty result for that.
  if (script.size() == 0) return turn.con.query(sql);
  if (script.size() == 1 && !onProgress) return runInOneStep(turn, script, sql);

  // With several statements, the result is that of the first one that returns rows.
  std::optional<capi::Result> result;
  for (size_t i = 0; i < script.size(); i++) {
    turn.throwIfCancelled();
    auto statement = script.prepare(i);
    auto current = runInTurn(turn, statement, onProgress);
    if (!result || !result->returnsRows()) result = std::move(current);
  }
  return std::move(*result);
}

capi::Result runNamedQuery(
    const QueuedConnection::Turn& turn,
    const std::string& sql,
    const DuckDBNamedParams& params,
    const OnProgress& onProgress) {
  capi::Statement statement(turn.con, sql);
  bindParameters(statement, params);
  return runInTurn(turn, statement, onProgress);
}

capi::Result runStatement(
    const QueuedConnection::Turn& turn,
    capi::Statement& statement,
    const std::optional<DuckDBParams>& params) {
  bindParameters(statement, params.value_or(DuckDBParams()));
  return runInTurn(turn, statement, std::nullopt);
}

capi::Result runNamedStatement(
    const QueuedConnection::Turn& turn,
    capi::Statement& statement,
    const DuckDBNamedParams& params) {
  bindParameters(statement, params);
  return runInTurn(turn, statement, std::nullopt);
}

capi::Result startStream(
    capi::Connection& con,
    const std::string& sql,
    const DuckDBParams& params,
    const OnProgress& onProgress) {
  return startAnyStream(con, sql, params, onProgress);
}

capi::Result startNamedStream(
    capi::Connection& con,
    const std::string& sql,
    const DuckDBNamedParams& params,
    const OnProgress& onProgress) {
  return startAnyStream(con, sql, params, onProgress);
}

BatchResult runBatch(const QueuedConnection::Turn& turn, const std::vector<BatchCommand>& commands) {
  // If one of these is interrupted halfway, the transaction stays open for the next call.
  auto runTransactionStep = [&](const char* sql) {
    turn.runUninterrupted([&]() { return turn.con.query(sql); });
  };

  runTransactionStep("BEGIN TRANSACTION");
  try {
    double rowsAffected = 0;
    for (const auto& command : commands) {
      turn.throwIfCancelled();
      rowsAffected += runQuery(turn, command.query, command.params).changedRows();
    }
    turn.throwIfCancelled();
    runTransactionStep("COMMIT");
    return BatchResult(rowsAffected);
  } catch (...) {
    try {
      runTransactionStep("ROLLBACK");
    } catch (const std::exception&) {
      // Such as when COMMIT failed, which already ends the transaction. The first error matters.
    }
    throw;
  }
}

} // namespace margelo::nitro::rnduckdb
