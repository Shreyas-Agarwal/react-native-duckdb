// The only file that may use DuckDB's C++ classes, which can change in any version of DuckDB. Its C
// API returns the metrics of a query without the names of some of them, so it cannot give the same
// JSON (docs/decisions/0007-c-api-port.md).
#include "profiling.hpp"
#include "duckdb.hpp"
#include "duckdb/main/client_config.hpp"
#include "duckdb/main/client_context.hpp"
#include "duckdb/main/profiler/profiler_print_format.hpp"
#include <stdexcept>

namespace margelo::nitro::rnduckdb {

std::string profilingInfo(const capi::Connection& connection) {
  // In DuckDB 2.0, the handle of a connection is a pointer to the C++ object.
  auto& con = *reinterpret_cast<duckdb::Connection*>(connection.handle());
  if (!duckdb::ClientConfig::GetConfig(*con.context).enable_profiler) {
    throw std::runtime_error(
      "[DuckDB] Profiling is not enabled. Run: PRAGMA enable_profiling = 'json'");
  }
  return con.GetProfilingInformation(duckdb::ProfilerPrintFormat::JSON());
}

} // namespace margelo::nitro::rnduckdb
