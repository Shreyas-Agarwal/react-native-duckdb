#pragma once

#include <string>

namespace margelo::nitro::rnduckdb {

struct StoragePaths {
  std::string documents;
  std::string library;
  std::string databases;
  std::string external; // Empty if the device has none.
};

// The app's directories, read on first use. Implemented once per platform.
const StoragePaths& storagePaths();

} // namespace margelo::nitro::rnduckdb
