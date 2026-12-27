#include "HybridStreamingResult.hpp"
#include "capi/cppConnection.hpp"

namespace margelo::nitro::rnduckdb {

HybridStreamingResult::HybridStreamingResult(
    std::unique_ptr<duckdb::QueryResult> result,
    std::unique_ptr<capi::Connection> ownedConnection)
    : HybridObject(TAG),
      _stream(std::move(result)),
      _ownedConnection(std::move(ownedConnection)),
      _context(cppConnection(*_ownedConnection).context) {

  for (auto& name : _stream->names) {
    _columnNames.push_back(name);
  }
  for (auto& type : _stream->types) {
    _columnTypes.push_back(type.ToString());
    _logicalTypes.push_back(type);
  }
}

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
    auto dataChunk = _stream->FetchRaw();
    // DuckDB reports a failed fetch on the result and returns no chunk, which
    // otherwise looks the same as the end of the data.
    if (_stream->HasError()) {
      throw std::runtime_error("[DuckDB] " + _stream->GetError());
    }
    if (!dataChunk || dataChunk->size() == 0) {
      _isDone = true;
      release();
      return nullptr;
    }

    auto chunkSize = dataChunk->size();
    auto colCount = _logicalTypes.size();

    std::vector<std::vector<DuckDBValue>> columns(colCount);
    for (size_t c = 0; c < colCount; c++) {
      columns[c].reserve(chunkSize);
    }

    HybridQueryResult::materializeChunk(*dataChunk, _logicalTypes, columns);

    return std::make_shared<HybridQueryResult>(
      chunkSize, _columnNames, _columnTypes, std::move(columns));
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
  if (auto context = _context.lock()) context->Interrupt();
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
  _ownedConnection.reset();
  _released = true;
}

size_t HybridStreamingResult::getExternalMemorySize() noexcept {
  return _released ? 0 : (1024 * 1024);
}

} // namespace margelo::nitro::rnduckdb
