#pragma once

#include "Type.hpp"
#include <string>
#include <string_view>
#include <vector>

namespace margelo::nitro::rnduckdb::capi {

// Reads the values that DuckDB hands over for one column, and for the types inside it.
// Valid for as long as the chunk that the vector comes from.
class VectorView {
public:
  VectorView(const Type& type, duckdb_vector vector);

  bool isNull(idx_t row) const {
    return _type.id == DUCKDB_TYPE_SQLNULL ||
      (_validity && !duckdb_validity_row_is_valid(_validity, row)) ||
      (_type.id == DUCKDB_TYPE_VARIANT && isVariantNull(row));
  }

  template <typename T>
  const T& at(idx_t row) const {
    return static_cast<const T*>(_data)[row];
  }

  // Only for VARCHAR and BLOB.
  std::string_view bytes(idx_t row) const;

  const void* data() const { return _data; }

  // Whether isNull() has to be asked for every row.
  bool canHaveNulls() const {
    return _validity || _type.id == DUCKDB_TYPE_SQLNULL || _type.id == DUCKDB_TYPE_VARIANT;
  }

  // These add the value of a row to `out`. A nested value becomes JSON.
  // The row must not be NULL for appendText().
  void appendText(idx_t row, std::string& out) const;
  void appendJson(idx_t row, std::string& out) const;

private:
  // Reads a single value, as row 0.
  VectorView(const Type& type, const void* value) : _type(type), _data(value) {}

  // A VARIANT can hold a NULL of its own.
  bool isVariantNull(idx_t row) const;
  // Adds one of the values that the VARIANT of a row consists of. The first one contains the others.
  void appendVariant(idx_t row, idx_t index, std::string& out) const;

  const Type& _type;
  const void* _data = nullptr;
  uint64_t* _validity = nullptr;
  // The same as in Type.
  std::vector<VectorView> _children;
};

} // namespace margelo::nitro::rnduckdb::capi
