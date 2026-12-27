#include "HybridDuckDB.hpp"
#include "CaCertificates.hpp"
#include "HybridDatabase.hpp"
#include "StoragePaths.hpp"
#include "utils.hpp"
#include <cstdio>
#include <stdexcept>

namespace margelo::nitro::rnduckdb {

std::string HybridDuckDB::getVersion() {
  return duckdb_library_version();
}

std::string HybridDuckDB::getDocumentsPath() { return storagePaths().documents; }
std::string HybridDuckDB::getLibraryPath() { return storagePaths().library; }
std::string HybridDuckDB::getDatabasePath() { return storagePaths().databases; }
std::string HybridDuckDB::getExternalStoragePath() { return storagePaths().external; }
std::string HybridDuckDB::getDefaultPath() { return storagePaths().documents; }

std::shared_ptr<HybridDatabaseSpec> HybridDuckDB::open(
    const std::string& path,
    const std::unordered_map<std::string, std::string>& config) {

  const auto& docPath = storagePaths().documents;
  const capi::Database::Settings defaults = {
    {"memory_limit", "256MB"},
    {"temp_directory", docPath + "/.duckdb_tmp"},
    // DuckDB would otherwise download an extension that a query needs, and run it. An app can only
    // use the extensions that it was built with.
    {"autoinstall_known_extensions", "false"},
    {"autoload_known_extensions", "false"},
  };

  // The settings below can only be changed once the database is open, so the app's lock comes last.
  auto settings = config;
  const auto lock = settings.extract("lock_configuration");

  auto db = std::make_shared<capi::Database>(resolvePath(docPath, path), defaults, settings);
  auto con = std::make_shared<QueuedConnection>(*db);

  // Set home_directory at runtime so duckdb_extensions() and ATTACH relative
  // paths work on mobile (no $HOME env var on Android/iOS).
  con->run([&](const auto& turn) {
    turn.con.set("home_directory", docPath);
#if defined(__ANDROID__) && defined(RNDUCKDB_HTTPFS)
    if (!caCertificatesFile().empty()) turn.con.setGlobal("ca_cert_file", caCertificatesFile());
#endif
    if (lock && !turn.con.setGlobal(lock.key(), lock.mapped())) {
      throw std::runtime_error("[DuckDB] Cannot open a database with the setting lock_configuration = '" + lock.mapped() + "'");
    }
  });

  return std::make_shared<HybridDatabase>(std::move(db), std::move(con), docPath);
}

void HybridDuckDB::deleteDatabase(const std::string& path) {
  auto resolvedPath = resolvePath(storagePaths().documents, path);

  if (resolvedPath == ":memory:") {
    throw std::runtime_error("[DuckDB] Cannot delete in-memory database");
  }

  std::remove(resolvedPath.c_str());
  std::remove((resolvedPath + ".wal").c_str());
  std::remove((resolvedPath + ".tmp").c_str());
}

size_t HybridDuckDB::getExternalMemorySize() noexcept {
  return 0;
}

} // namespace margelo::nitro::rnduckdb
