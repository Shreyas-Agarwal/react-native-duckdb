#include "HybridStreamingResult.hpp"
#include <utility>

namespace margelo::nitro::rnduckdb {

HybridStreamingResult::HybridStreamingResult(
    capi::Result stream, std::unique_ptr<capi::Connection> connection)
    : HybridObject(TAG),
      _stream(std::move(stream)),
      _connection(std::move(connection)),
      _columnNames(_stream->columnNames()),
      _columnTypes(_stream->columnTypes()) {}

bool HybridStreamingResult::getIsDone() {
  return _isDone || _closed;
}

double HybridStreamingResult::getColumnCount() {
  return static_cast<double>(_columnNames.size());
}

std::vector<std::string> HybridStreamingResult::getColumnNames() {
  return _columnNames;
}

std::vector<std::string> HybridStreamingResult::getColumnTypes() {
  return _columnTypes;
}

std::shared_ptr<HybridQueryResultSpec> HybridStreamingResult::fetchNextChunk() {
  std::lock_guard<std::mutex> lock(_mutex);
  if (_closed) return nullptr;
  if (_error) throw std::runtime_error(*_error);
  if (_isDone) return nullptr;

  try {
    auto rows = _stream->nextRows();
    if (!rows) {
      _isDone = true;
      release();
      return nullptr;
    }
    return std::make_shared<HybridQueryResult>(_columnNames, _columnTypes, std::move(*rows));
  } catch (const std::exception& e) {
    // close() interrupted this fetch.
    if (_closed) return nullptr;
    // The chunk being read is lost, so carrying on would leave a gap.
    _error = e.what();
    release();
    throw;
  }
}

std::shared_ptr<Promise<std::optional<std::shared_ptr<HybridQueryResultSpec>>>>
HybridStreamingResult::fetchChunk() {
  // The task holds the stream, so it stays alive if JavaScript drops it mid-fetch.
  auto self = shared_cast<HybridStreamingResult>();
  return Promise<std::optional<std::shared_ptr<HybridQueryResultSpec>>>::async(
    [self]() -> std::optional<std::shared_ptr<HybridQueryResultSpec>> {
      std::shared_ptr<HybridQueryResultSpec> chunk;
      try {
        chunk = self->fetchNextChunk();
      } catch (...) {
        self->releaseIfClosed();
        throw;
      }
      self->releaseIfClosed();
      if (!chunk || self->_closed) return std::nullopt;
      return chunk;
    });
}

void HybridStreamingResult::close() {
  // Does not wait for a running fetch, because this is the JavaScript thread.
  _closed = true;
  {
    std::lock_guard<std::mutex> lock(_connectionMutex);
    if (_connection) _connection->interrupt();
  }
  releaseIfClosed();
}

void HybridStreamingResult::releaseIfClosed() {
  if (!_closed) return;
  // If a fetch holds the lock, it calls this again once it has let go of it.
  std::unique_lock<std::mutex> lock(_mutex, std::try_to_lock);
  if (lock) release();
}

void HybridStreamingResult::release() {
  _stream.reset();
  std::unique_ptr<capi::Connection> connection;
  {
    std::lock_guard<std::mutex> lock(_connectionMutex);
    connection = std::move(_connection);
  }
  // Outside the lock, because closing a connection can take a while.
  connection.reset();
  _released = true;
}

size_t HybridStreamingResult::getExternalMemorySize() noexcept {
  return _released ? 0 : (1024 * 1024);
}

} // namespace margelo::nitro::rnduckdb
