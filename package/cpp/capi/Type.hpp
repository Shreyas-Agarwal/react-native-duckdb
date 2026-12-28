#pragma once

#include <string>
#include <vector>
#include "duckdb.h"

namespace margelo::nitro::rnduckdb::capi {

// Everything about a DuckDB type that is needed to read its values.
struct Type {
  // DUCKDB_TYPE_INVALID if the C API does not know the type.
  duckdb_type id = DUCKDB_TYPE_INVALID;
  // As DuckDB writes it, such as DECIMAL(10,2). The C API has no function for this.
  std::string name;

  // DECIMAL and ENUM: the integer type that holds the values.
  duckdb_type storage = DUCKDB_TYPE_INVALID;
  // DECIMAL
  uint8_t width = 0;
  uint8_t scale = 0;
  // ARRAY
  idx_t arraySize = 0;
  // The values of an ENUM, the fields of a STRUCT or the members of a UNION
  std::vector<std::string> labels;
  // LIST and ARRAY: the type of the elements. MAP: key and value. STRUCT and UNION: as in labels.
  // VARIANT: the fields that DuckDB stores it in.
  std::vector<Type> children;

  Type() = default;
  explicit Type(duckdb_logical_type handle);

  // Whether this type and all types inside it are known.
  bool isKnown() const;
};

} // namespace margelo::nitro::rnduckdb::capi
