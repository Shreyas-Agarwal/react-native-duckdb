#include "Type.hpp"
#include "keywords.hpp"
#include <algorithm>
#include <cctype>

namespace margelo::nitro::rnduckdb::capi {

namespace {

std::string takeString(char* text) {
  if (!text) return "";
  std::string result = text;
  duckdb_free(text);
  return result;
}

// Takes over the handle.
Type takeType(duckdb_logical_type handle) {
  struct Owner {
    duckdb_logical_type handle;
    ~Owner() { duckdb_destroy_logical_type(&handle); }
  } owner{handle};
  return Type(handle);
}

std::string quoted(const std::string& text, char quote) {
  std::string result(1, quote);
  for (char c : text) {
    if (c == quote) result += quote;
    result += c;
  }
  return result + quote;
}

// DuckDB puts a name in quotes only if SQL needs them.
std::string identifier(const std::string& name) {
  bool isPlain = true;
  std::string lower;
  for (size_t i = 0; i < name.size(); i++) {
    char c = name[i];
    bool isLetter = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_';
    bool isDigit = c >= '0' && c <= '9';
    if (!isLetter && !(isDigit && i > 0)) isPlain = false;
    lower += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  }
  if (isPlain && !std::binary_search(std::begin(KEYWORDS), std::end(KEYWORDS), lower)) return name;
  return quoted(name, '"');
}

const char* simpleName(duckdb_type id) {
  switch (id) {
    case DUCKDB_TYPE_BOOLEAN: return "BOOLEAN";
    case DUCKDB_TYPE_TINYINT: return "TINYINT";
    case DUCKDB_TYPE_SMALLINT: return "SMALLINT";
    case DUCKDB_TYPE_INTEGER: return "INTEGER";
    case DUCKDB_TYPE_BIGINT: return "BIGINT";
    case DUCKDB_TYPE_UTINYINT: return "UTINYINT";
    case DUCKDB_TYPE_USMALLINT: return "USMALLINT";
    case DUCKDB_TYPE_UINTEGER: return "UINTEGER";
    case DUCKDB_TYPE_UBIGINT: return "UBIGINT";
    case DUCKDB_TYPE_HUGEINT: return "HUGEINT";
    case DUCKDB_TYPE_UHUGEINT: return "UHUGEINT";
    case DUCKDB_TYPE_BIGNUM: return "BIGNUM";
    case DUCKDB_TYPE_FLOAT: return "FLOAT";
    case DUCKDB_TYPE_DOUBLE: return "DOUBLE";
    case DUCKDB_TYPE_VARCHAR: return "VARCHAR";
    case DUCKDB_TYPE_BLOB: return "BLOB";
    case DUCKDB_TYPE_BIT: return "BIT";
    case DUCKDB_TYPE_UUID: return "UUID";
    case DUCKDB_TYPE_DATE: return "DATE";
    case DUCKDB_TYPE_TIME: return "TIME";
    case DUCKDB_TYPE_TIME_NS: return "TIME_NS";
    case DUCKDB_TYPE_TIME_TZ: return "TIME WITH TIME ZONE";
    case DUCKDB_TYPE_TIMESTAMP: return "TIMESTAMP";
    case DUCKDB_TYPE_TIMESTAMP_S: return "TIMESTAMP_S";
    case DUCKDB_TYPE_TIMESTAMP_MS: return "TIMESTAMP_MS";
    case DUCKDB_TYPE_TIMESTAMP_NS: return "TIMESTAMP_NS";
    case DUCKDB_TYPE_TIMESTAMP_TZ: return "TIMESTAMP WITH TIME ZONE";
    case DUCKDB_TYPE_INTERVAL: return "INTERVAL";
    case DUCKDB_TYPE_SQLNULL: return "\"NULL\"";
    case DUCKDB_TYPE_ANY: return "ANY";
    case DUCKDB_TYPE_STRING_LITERAL: return "STRING_LITERAL";
    case DUCKDB_TYPE_INTEGER_LITERAL: return "INTEGER_LITERAL";
    default: return "UNKNOWN";
  }
}

// "STRUCT(a INTEGER, b VARCHAR)", or without the labels if they are empty.
std::string nameWithFields(const std::string& start, const Type& type) {
  std::string name = start + "(";
  bool isUnnamed = !type.labels.empty() && type.labels[0].empty();
  for (size_t i = 0; i < type.children.size(); i++) {
    if (i > 0) name += ", ";
    if (!isUnnamed) name += identifier(type.labels[i]) + " ";
    name += type.children[i].name;
  }
  return name + ")";
}

} // namespace

Type::Type(duckdb_logical_type handle) : id(duckdb_get_type_id(handle)) {
  switch (id) {
    case DUCKDB_TYPE_DECIMAL:
      storage = duckdb_decimal_internal_type(handle);
      width = duckdb_decimal_width(handle);
      scale = duckdb_decimal_scale(handle);
      name = "DECIMAL(" + std::to_string(width) + "," + std::to_string(scale) + ")";
      break;
    case DUCKDB_TYPE_ENUM: {
      storage = duckdb_enum_internal_type(handle);
      auto count = duckdb_enum_dictionary_size(handle);
      labels.reserve(count);
      name = "ENUM(";
      for (uint32_t i = 0; i < count; i++) {
        labels.push_back(takeString(duckdb_enum_dictionary_value(handle, i)));
        if (i > 0) name += ", ";
        name += quoted(labels.back(), '\'');
      }
      name += ")";
      break;
    }
    case DUCKDB_TYPE_LIST:
      children.push_back(takeType(duckdb_list_type_child_type(handle)));
      name = children[0].name + "[]";
      break;
    case DUCKDB_TYPE_ARRAY:
      arraySize = duckdb_array_type_array_size(handle);
      children.push_back(takeType(duckdb_array_type_child_type(handle)));
      name = children[0].name + "[" + std::to_string(arraySize) + "]";
      break;
    case DUCKDB_TYPE_MAP:
      children.push_back(takeType(duckdb_map_type_key_type(handle)));
      children.push_back(takeType(duckdb_map_type_value_type(handle)));
      name = "MAP(" + children[0].name + ", " + children[1].name + ")";
      break;
    case DUCKDB_TYPE_STRUCT:
      for (idx_t i = 0; i < duckdb_struct_type_child_count(handle); i++) {
        labels.push_back(takeString(duckdb_struct_type_child_name(handle, i)));
        children.push_back(takeType(duckdb_struct_type_child_type(handle, i)));
      }
      name = nameWithFields("STRUCT", *this);
      break;
    case DUCKDB_TYPE_UNION:
      for (idx_t i = 0; i < duckdb_union_type_member_count(handle); i++) {
        labels.push_back(takeString(duckdb_union_type_member_name(handle, i)));
        children.push_back(takeType(duckdb_union_type_member_type(handle, i)));
      }
      name = nameWithFields("UNION", *this);
      break;
    case DUCKDB_TYPE_VARIANT:
      // Stored as a struct. VectorView knows its fields.
      for (idx_t i = 0; i < duckdb_struct_type_child_count(handle); i++) {
        children.push_back(takeType(duckdb_struct_type_child_type(handle, i)));
      }
      name = "VARIANT";
      break;
    default:
      name = simpleName(id);
  }
  // The name that an extension gave to a type, such as JSON.
  auto alias = takeString(duckdb_logical_type_get_alias(handle));
  if (!alias.empty()) name = alias;
}

bool Type::isKnown() const {
  return id != DUCKDB_TYPE_INVALID &&
    std::all_of(children.begin(), children.end(), [](const Type& type) { return type.isKnown(); });
}

} // namespace margelo::nitro::rnduckdb::capi
