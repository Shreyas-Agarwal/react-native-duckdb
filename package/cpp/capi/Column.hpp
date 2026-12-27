#pragma once

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string_view>
#include <vector>

namespace margelo::nitro::rnduckdb::capi {

// A block of memory with a fixed size. Unlike std::vector, it does not write zeros first.
class Bytes {
public:
  explicit Bytes(size_t size) : _data(new uint8_t[size]), _size(size) {}

  uint8_t* data() const { return _data.get(); }
  size_t size() const { return _size; }

private:
  std::unique_ptr<uint8_t[]> _data;
  size_t _size;
};

// Collects bytes when it is not known how many will come, and joins them at the end.
class GrowingBytes {
public:
  // Room for `size` more bytes, all next to each other. The caller has to fill all of it.
  uint8_t* extend(size_t size) {
    if (_blocks.empty() || _blocks.back().bytes->size() - _blocks.back().used < size) {
      // The first block fits exactly, so the rows of a single chunk are never copied again.
      _blocks.push_back({std::make_shared<Bytes>(std::max(size, _size / 2)), 0});
    }
    auto& block = _blocks.back();
    auto* start = block.bytes->data() + block.used;
    block.used += size;
    _size += size;
    return start;
  }

  size_t size() const { return _size; }

  std::shared_ptr<Bytes> finish() {
    if (_blocks.size() == 1 && _blocks[0].used == _blocks[0].bytes->size()) {
      return std::move(_blocks[0].bytes);
    }
    auto joined = std::make_shared<Bytes>(_size);
    auto* target = joined->data();
    for (auto& block : _blocks) {
      std::memcpy(target, block.bytes->data(), block.used);
      target += block.used;
      block.bytes.reset();
    }
    return joined;
  }

private:
  struct Block {
    std::shared_ptr<Bytes> bytes;
    size_t used;
  };
  std::vector<Block> _blocks;
  size_t _size = 0;
};

// All values of one column, in as few blocks of memory as possible.
struct Column {
  enum class Kind {
    Boolean,
    Int8,
    Int16,
    Int32,
    Int64,
    Uint8,
    Uint16,
    Uint32,
    Uint64,
    Float,
    Double,
    // Every type without a matching kind is text, and nested values are JSON.
    Text,
    Blob,
  };

  Kind kind;
  // Numbers and booleans: one value per row, and 0 for NULL.
  // Text and BLOB: the bytes of all values, one after the other.
  std::shared_ptr<Bytes> values;
  // One byte per row: 1 for a value, 0 for NULL.
  std::shared_ptr<Bytes> validity;
  // Only for text and BLOB: where each value starts, and at the end where the last one stops.
  std::shared_ptr<Bytes> offsets;

  bool isNull(size_t row) const { return validity->data()[row] == 0; }

  template <typename T>
  T number(size_t row) const {
    return reinterpret_cast<const T*>(values->data())[row];
  }

  std::string_view bytes(size_t row) const {
    auto* starts = reinterpret_cast<const uint32_t*>(offsets->data());
    return {reinterpret_cast<const char*>(values->data()) + starts[row],
            static_cast<size_t>(starts[row + 1] - starts[row])};
  }

  size_t size() const {
    return values->size() + validity->size() + (offsets ? offsets->size() : 0);
  }
};

struct Rows {
  size_t count = 0;
  std::vector<Column> columns;
};

} // namespace margelo::nitro::rnduckdb::capi
