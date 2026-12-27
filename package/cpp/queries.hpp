#pragma once

#include "BatchCommand.hpp"
#include "BatchResult.hpp"
#include "QueuedConnection.hpp"
#include "capi/Result.hpp"
#include "duckdb_includes.hpp"
#include "types.hpp"
#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace margelo::nitro::rnduckdb {

// Running queries in DuckDB. All of these throw if the query fails.
// They also run on background threads, so none of them uses an object that JavaScript holds.

using OnProgress = std::optional<std::function<void(double)>>;

// Runs a query that DuckDB has prepared, and reports its progress.
std::unique_ptr<duckdb::QueryResult> runPending(
    capi::Connection& con,
    std::unique_ptr<duckdb::PendingQueryResult> pending,
    const OnProgress& onProgress);

capi::Result runQuery(
    const QueuedConnection::Turn& turn,
    const std::string& sql,
    const std::optional<DuckDBParams>& params,
    const OnProgress& onProgress = std::nullopt);

capi::Result runNamedQuery(
    const QueuedConnection::Turn& turn,
    const std::string& sql,
    const DuckDBNamedParams& params,
    const OnProgress& onProgress = std::nullopt);

capi::Result runStatement(
    const QueuedConnection::Turn& turn,
    duckdb::PreparedStatement& statement,
    const std::optional<DuckDBParams>& params);

capi::Result runNamedStatement(
    const QueuedConnection::Turn& turn,
    duckdb::PreparedStatement& statement,
    const DuckDBNamedParams& params);

// Runs all commands in one transaction, and rolls it back if one of them fails.
BatchResult runBatch(const QueuedConnection::Turn& turn, const std::vector<BatchCommand>& commands);

} // namespace margelo::nitro::rnduckdb
