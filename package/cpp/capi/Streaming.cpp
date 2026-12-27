// The only file that may use functions that DuckDB wants to remove from its C API. Version 1 of the
// C API has no other way to stream (docs/decisions/0007-c-api-port.md).
#undef DUCKDB_API_NO_DEPRECATED

#include "Statement.hpp"

namespace margelo::nitro::rnduckdb::capi {

PendingResult Statement::startStreaming() {
  duckdb_pending_result pending = nullptr;
  auto state = duckdb_pending_prepared_streaming(_handle, &pending);
  return PendingResult(state, pending);
}

} // namespace margelo::nitro::rnduckdb::capi
