#pragma once

#include "BatchCommand.hpp"
#include "BatchResult.hpp"
#include "QueuedConnection.hpp"
#include "capi/Result.hpp"
#include "capi/Statement.hpp"
#include "types.hpp"
#include <functional>
#include <optional>
#include <string>
#include <vector>

namespace margelo::nitro::rnduckdb {

// Running queries in DuckDB. All of these throw if the query fails.
// They also run on background threads, so none of them uses an object that JavaScript holds.

using OnProgress = std::optional<std::function<void(double)>>;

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
    capi::Statement& statement,
    const std::optional<DuckDBParams>& params);

capi::Result runNamedStatement(
    const QueuedConnection::Turn& turn,
    capi::Statement& statement,
    const DuckDBNamedParams& params);

// Starts one statement on a connection of its own. The result hands over its rows with nextRows().
capi::Result startStream(
    capi::Connection& con,
    const std::string& sql,
    const DuckDBParams& params,
    const OnProgress& onProgress);

capi::Result startNamedStream(
    capi::Connection& con,
    const std::string& sql,
    const DuckDBNamedParams& params,
    const OnProgress& onProgress);

// Runs all commands in one transaction, and rolls it back if one of them fails.
BatchResult runBatch(const QueuedConnection::Turn& turn, const std::vector<BatchCommand>& commands);

} // namespace margelo::nitro::rnduckdb
