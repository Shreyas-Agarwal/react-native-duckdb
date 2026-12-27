#pragma once

#include "capi/Connection.hpp"
#include <string>

namespace margelo::nitro::rnduckdb {

// DuckDB's profile of the last query, as JSON. Throws if profiling is off.
std::string profilingInfo(const capi::Connection& connection);

} // namespace margelo::nitro::rnduckdb
