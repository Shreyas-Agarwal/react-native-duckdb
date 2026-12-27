#include "Database.hpp"
#include <stdexcept>

namespace margelo::nitro::rnduckdb::capi {

namespace {

struct Config {
  duckdb_config handle = nullptr;

  Config() {
    if (duckdb_create_config(&handle) != DuckDBSuccess) {
      throw std::runtime_error("[DuckDB] Cannot create the settings for the database");
    }
  }
  ~Config() { duckdb_destroy_config(&handle); }

  Config(const Config&) = delete;
  Config& operator=(const Config&) = delete;

  void set(const Database::Settings& settings) {
    for (const auto& [name, value] : settings) {
      if (duckdb_set_config(handle, name.c_str(), value.c_str()) == DuckDBSuccess) continue;
      // DuckDB does not say why. A name it does not know is not an error until the database opens.
      throw std::runtime_error(
        "[DuckDB] Cannot open a database with the setting " + name + " = '" + value +
        "'. Either the value is not valid, or this setting can only be changed with SET after opening.");
    }
  }
};

} // namespace

Database::Database(const std::string& path, const Settings& defaults, const Settings& settings) {
  Config config;
  config.set(defaults);
  config.set(settings);

  char* error = nullptr;
  if (duckdb_open_ext(path.c_str(), &_handle, config.handle, &error) != DuckDBSuccess) {
    std::string message = error ? error : "Cannot open the database";
    duckdb_free(error);
    throw std::runtime_error("[DuckDB] " + message);
  }
}

} // namespace margelo::nitro::rnduckdb::capi
