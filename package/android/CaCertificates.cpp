#include "CaCertificates.hpp"
#include "StoragePaths.hpp"
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <unistd.h>
#include <vector>

namespace margelo::nitro::rnduckdb {

namespace {

namespace fs = std::filesystem;

std::string readFile(const fs::path& path) {
  std::ifstream file(path, std::ios::binary);
  std::ostringstream content;
  content << file.rdbuf();
  return content.str();
}

// Some of the files also describe the certificate in plain text.
void appendCertificates(const std::string& text, std::string& out) {
  constexpr std::string_view begin = "-----BEGIN CERTIFICATE-----";
  constexpr std::string_view end = "-----END CERTIFICATE-----";
  size_t start = 0;
  while ((start = text.find(begin, start)) != std::string::npos) {
    auto stop = text.find(end, start);
    if (stop == std::string::npos) return;
    stop += end.size();
    out.append(text, start, stop - start).append("\n");
    start = stop;
  }
}

std::string systemCertificates() {
  // Certificates that the user turned off in Android's settings. Every user of the phone has a folder.
  const auto removed =
    fs::path("/data/misc/user") / std::to_string(getuid() / 100000) / "cacerts-removed";

  // Android 14 and newer update the first folder through Google Play. Older versions only have the second.
  for (const char* folder : {"/apex/com.android.conscrypt/cacerts", "/system/etc/security/cacerts"}) {
    std::error_code error;
    std::vector<fs::path> files;
    for (fs::directory_iterator it(folder, error), last; !error && it != last; it.increment(error)) {
      std::error_code ignored;
      if (!fs::exists(removed / it->path().filename(), ignored)) files.push_back(it->path());
    }
    std::sort(files.begin(), files.end());

    std::string certificates;
    for (const auto& file : files) appendCertificates(readFile(file), certificates);
    if (!certificates.empty()) return certificates;
  }
  return "";
}

std::string writeCertificates() {
  const auto certificates = systemCertificates();
  if (certificates.empty()) return "";

  // Android's folder for files that do not belong in a backup.
  const auto folder = fs::path(storagePaths().documents).parent_path() / "no_backup";
  const auto path = folder / "react-native-duckdb-ca-certificates.pem";
  if (readFile(path) == certificates) return path;

  std::error_code error;
  fs::create_directories(folder, error);
  // Renamed when complete, because another process of the app may be reading the file.
  const auto temporary = fs::path(path).concat("." + std::to_string(getpid()));
  std::ofstream file(temporary, std::ios::binary | std::ios::trunc);
  file << certificates;
  file.close();
  if (file) fs::rename(temporary, path, error);
  if (!file || error) {
    fs::remove(temporary, error);
    return "";
  }
  return path;
}

} // namespace

const std::string& caCertificatesFile() {
  static const std::string path = writeCertificates();
  return path;
}

} // namespace margelo::nitro::rnduckdb
