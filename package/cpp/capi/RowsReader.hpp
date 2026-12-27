#pragma once

#include "Column.hpp"
#include "Type.hpp"
#include "VectorView.hpp"
#include <string>
#include <vector>

namespace margelo::nitro::rnduckdb::capi {

// Copies the chunks that DuckDB hands over into columns that we own.
class RowsReader {
public:
  // Both have to stay alive for as long as the reader.
  // Throws if there is a column that the C API cannot read.
  RowsReader(const std::vector<std::string>& names, const std::vector<Type>& types);

  void append(duckdb_data_chunk chunk);
  Rows finish();

private:
  struct Target {
    const std::string& name;
    const Type& type;
    Column::Kind kind;
    // The size of one number, or 0 for text and BLOB.
    size_t width;
    GrowingBytes values;
    GrowingBytes validity;
    GrowingBytes offsets;
  };

  static void appendNumbers(Target& target, const VectorView& view, size_t count);
  static void appendBytes(Target& target, const VectorView& view, size_t count);

  std::vector<Target> _targets;
  size_t _count = 0;
};

} // namespace margelo::nitro::rnduckdb::capi
