#pragma once

#include "HybridStreamingResultSpec.hpp"
#include "HybridQueryResult.hpp"
#include "types.hpp"
#include "capi/Connection.hpp"
#include "capi/Result.hpp"
#include <atomic>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <vector>
#include <NitroModules/Promise.hpp>

namespace margelo::nitro::rnduckdb {

class HybridStreamingResult : public HybridStreamingResultSpec {
public:
  // The connection is only for this stream.
  HybridStreamingResult(capi::Result stream, std::unique_ptr<capi::Connection> connection);

  ~HybridStreamingResult() override {
    close();
  }

  // Properties
  bool getIsDone() override;
  double getColumnCount() override;
  std::vector<std::string> getColumnNames() override;
  std::vector<std::string> getColumnTypes() override;

  // Methods
  std::shared_ptr<Promise<std::optional<std::shared_ptr<HybridQueryResultSpec>>>> fetchChunk() override;
  void close() override;

  size_t getExternalMemorySize() noexcept override;

private:
  std::shared_ptr<HybridQueryResultSpec> fetchNextChunk();
  // The caller must hold _mutex.
  void release();
  // Releases the stream after close(), unless a fetch is running, which then does it.
  void releaseIfClosed();

  std::optional<capi::Result> _stream;
  // Has its own mutex, so that close() can interrupt a running fetch, which holds _mutex.
  std::unique_ptr<capi::Connection> _connection;
  std::mutex _connectionMutex;
  // Set when a fetch fails, so that a failed stream never looks finished.
  std::optional<std::string> _error;
  // Atomic because JavaScript reads them while a background thread fetches.
  std::atomic<bool> _isDone{false};
  std::atomic<bool> _closed{false};
  std::atomic<bool> _released{false};
  std::mutex _mutex;

  std::vector<std::string> _columnNames;
  std::vector<std::string> _columnTypes;

  static constexpr auto TAG = "StreamingResult";
};

} // namespace margelo::nitro::rnduckdb
