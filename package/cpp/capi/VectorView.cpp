#include "VectorView.hpp"
#include <cctype>
#include <charconv>
#include <cstring>
#include <stdexcept>

namespace margelo::nitro::rnduckdb::capi {

namespace {

constexpr char HEX[] = "0123456789abcdef";

std::string_view bytesOf(const duckdb_string_t& value) {
  // The function does not change the value, although it does not say so.
  auto* text = const_cast<duckdb_string_t*>(&value);
  return {duckdb_string_t_data(text), duckdb_string_t_length(value)};
}

template <typename T>
void appendInteger(T value, std::string& out) {
  char text[24];
  auto end = std::to_chars(text, text + sizeof(text), value).ptr;
  out.append(text, end);
}

// Like DuckDB, without a 0 before the point if the type has no room for one.
void appendDecimal(int64_t value, uint8_t width, uint8_t scale, std::string& out) {
  if (value < 0) out += '-';
  // Not std::abs(), because the lowest number has no positive one.
  uint64_t digits = value < 0 ? -static_cast<uint64_t>(value) : static_cast<uint64_t>(value);
  std::string text;
  appendInteger(digits, text);
  size_t minimum = scale + (width > scale ? 1 : 0);
  if (text.size() < minimum) text.insert(0, minimum - text.size(), '0');
  if (scale > 0) text.insert(text.size() - scale, 1, '.');
  out += text;
}

// Adds a value as DuckDB writes it. Takes over the handle.
void appendValue(duckdb_value handle, std::string& out) {
  struct Owner {
    duckdb_value handle;
    char* text = nullptr;
    ~Owner() {
      duckdb_free(text);
      duckdb_destroy_value(&handle);
    }
  } owner{handle};
  owner.text = duckdb_get_varchar(handle);
  if (!owner.text) throw std::runtime_error("[DuckDB] Cannot turn a value into text");
  out += owner.text;
}

void appendBignum(const duckdb_string_t& value, std::string& out) {
  // DuckDB stores 3 bytes with the sign and the length, and then the number from its highest byte
  // on. All bytes are flipped if it is negative.
  constexpr size_t HEADER = 3;
  auto stored = bytesOf(value);
  bool isNegative = (static_cast<uint8_t>(stored[0]) & 0x80) == 0;
  std::string number(stored.substr(HEADER));
  if (isNegative) {
    for (char& c : number) c = static_cast<char>(~c);
  }
  auto* data = reinterpret_cast<uint8_t*>(number.data());
  appendValue(duckdb_create_bignum({data, number.size(), isNegative}), out);
}

void appendUuid(const duckdb_hugeint& value, std::string& out) {
  // DuckDB flips the highest bit, so that sorting the numbers also sorts the UUIDs.
  uint64_t halves[] = {static_cast<uint64_t>(value.upper) ^ (uint64_t(1) << 63), value.lower};
  for (int i = 0; i < 32; i++) {
    if (i == 8 || i == 12 || i == 16 || i == 20) out += '-';
    out += HEX[(halves[i / 16] >> (60 - 4 * (i % 16))) & 0xf];
  }
}

void appendJsonString(std::string_view text, std::string& out) {
  out += '"';
  for (char c : text) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (static_cast<unsigned char>(c) < 0x20) {
          out += "\\u00";
          out += HEX[c >> 4];
          out += HEX[c & 0xf];
        } else {
          out += c;
        }
    }
  }
  out += '"';
}

// DuckDB writes some numbers in a way that JSON does not have.
void appendJsonNumber(std::string number, std::string& out) {
  size_t start = number[0] == '-' ? 1 : 0;
  if (std::isalpha(static_cast<unsigned char>(number[start]))) {
    // nan, inf and -inf. JSON.stringify() also makes these null.
    number = "null";
  } else if (number[start] == '.') {
    // .50, if the type has no room for digits before the point.
    number.insert(start, "0");
  }
  out += number;
}

// The types of the values in a VARIANT. The C API does not have them, but they are part of DuckDB's
// file format, so their numbers do not change.
enum VariantType : uint8_t {
  VARIANT_NULL = 0,
  VARIANT_TRUE = 1,
  VARIANT_FALSE = 2,
  VARIANT_DECIMAL = 15,
  VARIANT_OBJECT = 29,
  VARIANT_ARRAY = 30,
};

struct PlainVariantType {
  duckdb_type id;
  // 0 if the value starts with its size.
  size_t size;
};

// The types that are stored as in a column of their own.
PlainVariantType plainVariantType(uint8_t type) {
  switch (type) {
    case 3: return {DUCKDB_TYPE_TINYINT, 1};
    case 4: return {DUCKDB_TYPE_SMALLINT, 2};
    case 5: return {DUCKDB_TYPE_INTEGER, 4};
    case 6: return {DUCKDB_TYPE_BIGINT, 8};
    case 7: return {DUCKDB_TYPE_HUGEINT, 16};
    case 8: return {DUCKDB_TYPE_UTINYINT, 1};
    case 9: return {DUCKDB_TYPE_USMALLINT, 2};
    case 10: return {DUCKDB_TYPE_UINTEGER, 4};
    case 11: return {DUCKDB_TYPE_UBIGINT, 8};
    case 12: return {DUCKDB_TYPE_UHUGEINT, 16};
    case 13: return {DUCKDB_TYPE_FLOAT, 4};
    case 14: return {DUCKDB_TYPE_DOUBLE, 8};
    case 16: return {DUCKDB_TYPE_VARCHAR, 0};
    case 17: return {DUCKDB_TYPE_BLOB, 0};
    case 18: return {DUCKDB_TYPE_UUID, 16};
    case 19: return {DUCKDB_TYPE_DATE, 4};
    case 20: return {DUCKDB_TYPE_TIME, 8};
    case 21: return {DUCKDB_TYPE_TIME_NS, 8};
    case 22: return {DUCKDB_TYPE_TIMESTAMP_S, 8};
    case 23: return {DUCKDB_TYPE_TIMESTAMP_MS, 8};
    case 24: return {DUCKDB_TYPE_TIMESTAMP, 8};
    case 25: return {DUCKDB_TYPE_TIMESTAMP_NS, 8};
    case 26: return {DUCKDB_TYPE_TIME_TZ, 8};
    case 27: return {DUCKDB_TYPE_TIMESTAMP_TZ, 8};
    case 28: return {DUCKDB_TYPE_INTERVAL, 16};
    case 31: return {DUCKDB_TYPE_BIGNUM, 0};
    case 32: return {DUCKDB_TYPE_BIT, 0};
    case 34: return {DUCKDB_TYPE_TIMESTAMP_TZ_NS, 8};
    default:
      throw std::runtime_error(
        "[DuckDB] Cannot read a value in a VARIANT. Convert the column to text in the query, with CAST(... AS VARCHAR).");
  }
}

// The bytes of a VARIANT, from the start of one of its values.
class VariantBytes {
public:
  VariantBytes(std::string_view all, uint32_t start) : _rest(all) { take(start); }

  std::string_view take(size_t size) {
    if (size > _rest.size()) throw std::runtime_error("[DuckDB] A VARIANT is incomplete");
    auto bytes = _rest.substr(0, size);
    _rest.remove_prefix(size);
    return bytes;
  }

  // 7 bits per byte, the lowest first. The highest bit tells whether there is another byte.
  uint32_t takeNumber() {
    uint32_t number = 0;
    for (int shift = 0; shift < 32; shift += 7) {
      auto byte = static_cast<uint8_t>(take(1)[0]);
      number |= static_cast<uint32_t>(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return number;
    }
    throw std::runtime_error("[DuckDB] A VARIANT has a number that is too long");
  }

private:
  std::string_view _rest;
};

// Refers to the bytes, unless they are short enough to fit inside.
duckdb_string_t stringOf(std::string_view bytes) {
  duckdb_string_t result{};
  auto size = static_cast<uint32_t>(bytes.size());
  if (size <= sizeof(result.value.inlined.inlined)) {
    result.value.inlined.length = size;
    std::memcpy(result.value.inlined.inlined, bytes.data(), size);
  } else {
    result.value.pointer.length = size;
    std::memcpy(result.value.pointer.prefix, bytes.data(), sizeof(result.value.pointer.prefix));
    result.value.pointer.ptr = const_cast<char*>(bytes.data());
  }
  return result;
}

} // namespace

VectorView::VectorView(const Type& type, duckdb_vector vector)
    : _type(type), _validity(duckdb_vector_get_validity(vector)) {
  switch (type.id) {
    case DUCKDB_TYPE_STRUCT:
      for (size_t i = 0; i < type.children.size(); i++) {
        _children.emplace_back(type.children[i], duckdb_struct_vector_get_child(vector, i));
      }
      break;
    case DUCKDB_TYPE_VARIANT:
      for (size_t i = 0; i < type.children.size(); i++) {
        _children.emplace_back(type.children[i], duckdb_struct_vector_get_child(vector, i));
      }
      break;
    case DUCKDB_TYPE_UNION:
      // A struct, with the number of the member first and then every member.
      _data = duckdb_vector_get_data(duckdb_struct_vector_get_child(vector, 0));
      for (size_t i = 0; i < type.children.size(); i++) {
        _children.emplace_back(type.children[i], duckdb_struct_vector_get_child(vector, i + 1));
      }
      break;
    case DUCKDB_TYPE_LIST:
      _data = duckdb_vector_get_data(vector);
      _children.emplace_back(type.children[0], duckdb_list_vector_get_child(vector));
      break;
    case DUCKDB_TYPE_MAP: {
      // A list of structs with a key and a value.
      _data = duckdb_vector_get_data(vector);
      auto entries = duckdb_list_vector_get_child(vector);
      _children.emplace_back(type.children[0], duckdb_struct_vector_get_child(entries, 0));
      _children.emplace_back(type.children[1], duckdb_struct_vector_get_child(entries, 1));
      break;
    }
    case DUCKDB_TYPE_ARRAY:
      _children.emplace_back(type.children[0], duckdb_array_vector_get_child(vector));
      break;
    default:
      _data = duckdb_vector_get_data(vector);
  }
}

std::string_view VectorView::bytes(idx_t row) const {
  return bytesOf(at<duckdb_string_t>(row));
}

void VectorView::appendText(idx_t row, std::string& out) const {
  switch (_type.id) {
    case DUCKDB_TYPE_BOOLEAN: out += at<bool>(row) ? "true" : "false"; break;
    case DUCKDB_TYPE_TINYINT: appendInteger(at<int8_t>(row), out); break;
    case DUCKDB_TYPE_SMALLINT: appendInteger(at<int16_t>(row), out); break;
    case DUCKDB_TYPE_INTEGER: appendInteger(at<int32_t>(row), out); break;
    case DUCKDB_TYPE_BIGINT: appendInteger(at<int64_t>(row), out); break;
    case DUCKDB_TYPE_UTINYINT: appendInteger(at<uint8_t>(row), out); break;
    case DUCKDB_TYPE_USMALLINT: appendInteger(at<uint16_t>(row), out); break;
    case DUCKDB_TYPE_UINTEGER: appendInteger(at<uint32_t>(row), out); break;
    case DUCKDB_TYPE_UBIGINT: appendInteger(at<uint64_t>(row), out); break;
    case DUCKDB_TYPE_HUGEINT: appendValue(duckdb_create_hugeint(at<duckdb_hugeint>(row)), out); break;
    case DUCKDB_TYPE_UHUGEINT:
      appendValue(duckdb_create_uhugeint(at<duckdb_uhugeint>(row)), out);
      break;
    case DUCKDB_TYPE_BIGNUM: appendBignum(at<duckdb_string_t>(row), out); break;
    case DUCKDB_TYPE_FLOAT: appendValue(duckdb_create_float(at<float>(row)), out); break;
    case DUCKDB_TYPE_DOUBLE: appendValue(duckdb_create_double(at<double>(row)), out); break;

    case DUCKDB_TYPE_DECIMAL: {
      if (_type.storage == DUCKDB_TYPE_HUGEINT) {
        appendValue(
          duckdb_create_decimal({_type.width, _type.scale, at<duckdb_hugeint>(row)}), out);
        break;
      }
      int64_t value = _type.storage == DUCKDB_TYPE_SMALLINT ? at<int16_t>(row)
        : _type.storage == DUCKDB_TYPE_INTEGER              ? at<int32_t>(row)
                                                            : at<int64_t>(row);
      appendDecimal(value, _type.width, _type.scale, out);
      break;
    }

    case DUCKDB_TYPE_VARCHAR:
    case DUCKDB_TYPE_BLOB: out += bytes(row); break;
    case DUCKDB_TYPE_ENUM: {
      size_t index = _type.storage == DUCKDB_TYPE_UTINYINT ? at<uint8_t>(row)
        : _type.storage == DUCKDB_TYPE_USMALLINT           ? at<uint16_t>(row)
                                                           : at<uint32_t>(row);
      out += _type.labels.at(index);
      break;
    }
    case DUCKDB_TYPE_UUID: appendUuid(at<duckdb_hugeint>(row), out); break;
    case DUCKDB_TYPE_BIT: {
      auto bits = bytesOf(at<duckdb_string_t>(row));
      // The function does not change the bits.
      auto* data = reinterpret_cast<uint8_t*>(const_cast<char*>(bits.data()));
      appendValue(duckdb_create_bit({data, bits.size()}), out);
      break;
    }

    case DUCKDB_TYPE_DATE: appendValue(duckdb_create_date(at<duckdb_date>(row)), out); break;
    case DUCKDB_TYPE_TIME: appendValue(duckdb_create_time(at<duckdb_time>(row)), out); break;
    case DUCKDB_TYPE_TIME_NS:
      appendValue(duckdb_create_time_ns(at<duckdb_time_ns>(row)), out);
      break;
    case DUCKDB_TYPE_TIME_TZ:
      appendValue(duckdb_create_time_tz_value(at<duckdb_time_tz>(row)), out);
      break;
    case DUCKDB_TYPE_TIMESTAMP:
      appendValue(duckdb_create_timestamp(at<duckdb_timestamp>(row)), out);
      break;
    case DUCKDB_TYPE_TIMESTAMP_S:
      appendValue(duckdb_create_timestamp_s(at<duckdb_timestamp_s>(row)), out);
      break;
    case DUCKDB_TYPE_TIMESTAMP_MS:
      appendValue(duckdb_create_timestamp_ms(at<duckdb_timestamp_ms>(row)), out);
      break;
    case DUCKDB_TYPE_TIMESTAMP_NS:
      appendValue(duckdb_create_timestamp_ns(at<duckdb_timestamp_ns>(row)), out);
      break;
    case DUCKDB_TYPE_TIMESTAMP_TZ:
      appendValue(duckdb_create_timestamp_tz(at<duckdb_timestamp>(row)), out);
      break;
    case DUCKDB_TYPE_TIMESTAMP_TZ_NS:
      appendValue(duckdb_create_timestamp_tz_ns(at<duckdb_timestamp_ns>(row)), out);
      break;
    case DUCKDB_TYPE_INTERVAL:
      appendValue(duckdb_create_interval(at<duckdb_interval>(row)), out);
      break;

    case DUCKDB_TYPE_LIST:
    case DUCKDB_TYPE_ARRAY:
    case DUCKDB_TYPE_MAP:
    case DUCKDB_TYPE_STRUCT:
    case DUCKDB_TYPE_UNION:
    case DUCKDB_TYPE_VARIANT: appendJson(row, out); break;

    default: throw std::runtime_error("[DuckDB] Cannot read a value of the type " + _type.name);
  }
}

void VectorView::appendJson(idx_t row, std::string& out) const {
  if (isNull(row)) {
    out += "null";
    return;
  }

  switch (_type.id) {
    case DUCKDB_TYPE_LIST:
    case DUCKDB_TYPE_ARRAY: {
      auto entry = _type.id == DUCKDB_TYPE_LIST
        ? at<duckdb_list_entry>(row)
        : duckdb_list_entry{row * _type.arraySize, _type.arraySize};
      out += '[';
      for (idx_t i = 0; i < entry.length; i++) {
        if (i > 0) out += ',';
        _children[0].appendJson(entry.offset + i, out);
      }
      out += ']';
      break;
    }
    case DUCKDB_TYPE_MAP: {
      auto entry = at<duckdb_list_entry>(row);
      out += '[';
      for (idx_t i = 0; i < entry.length; i++) {
        out += i > 0 ? ",{\"key\":" : "{\"key\":";
        _children[0].appendJson(entry.offset + i, out);
        out += ",\"value\":";
        _children[1].appendJson(entry.offset + i, out);
        out += '}';
      }
      out += ']';
      break;
    }
    case DUCKDB_TYPE_STRUCT:
      out += '{';
      for (size_t i = 0; i < _children.size(); i++) {
        if (i > 0) out += ',';
        appendJsonString(_type.labels[i], out);
        out += ':';
        _children[i].appendJson(row, out);
      }
      out += '}';
      break;
    case DUCKDB_TYPE_UNION: {
      size_t member = at<uint8_t>(row);
      out += "{\"tag\":";
      appendJsonString(_type.labels.at(member), out);
      out += ",\"value\":";
      _children.at(member).appendJson(row, out);
      out += '}';
      break;
    }
    case DUCKDB_TYPE_VARIANT: appendVariant(row, 0, out); break;

    case DUCKDB_TYPE_BOOLEAN:
    case DUCKDB_TYPE_TINYINT:
    case DUCKDB_TYPE_SMALLINT:
    case DUCKDB_TYPE_INTEGER:
    case DUCKDB_TYPE_BIGINT:
    case DUCKDB_TYPE_UTINYINT:
    case DUCKDB_TYPE_USMALLINT:
    case DUCKDB_TYPE_UINTEGER:
    case DUCKDB_TYPE_UBIGINT:
    case DUCKDB_TYPE_HUGEINT:
    case DUCKDB_TYPE_UHUGEINT: appendText(row, out); break;
    case DUCKDB_TYPE_FLOAT:
    case DUCKDB_TYPE_DOUBLE:
    case DUCKDB_TYPE_DECIMAL: {
      std::string number;
      appendText(row, number);
      appendJsonNumber(std::move(number), out);
      break;
    }

    case DUCKDB_TYPE_VARCHAR: appendJsonString(bytes(row), out); break;
    case DUCKDB_TYPE_BLOB:
      // \x and then the bytes in hexadecimal. JSON needs the backslash twice.
      out += "\"\\\\x";
      for (unsigned char c : bytes(row)) {
        out += HEX[c >> 4];
        out += HEX[c & 0xf];
      }
      out += '"';
      break;
    default: {
      std::string text;
      appendText(row, text);
      appendJsonString(text, out);
    }
  }
}

// DuckDB stores a VARIANT in four fields:
// - the names of all fields of its objects
// - for each value in an object or a list, the number of its name and the number of the value
// - for each value, its type and where it starts in the bytes
// - the bytes
bool VectorView::isVariantNull(idx_t row) const {
  const auto& values = _children[2];
  auto entry = values.at<duckdb_list_entry>(row);
  return entry.length == 0 || values._children[0]._children[0].at<uint8_t>(entry.offset) == VARIANT_NULL;
}

void VectorView::appendVariant(idx_t row, idx_t index, std::string& out) const {
  const auto& names = _children[0];
  const auto& links = _children[1];
  const auto& values = _children[2];
  auto firstName = names.at<duckdb_list_entry>(row).offset;
  auto firstLink = links.at<duckdb_list_entry>(row).offset;
  auto value = values.at<duckdb_list_entry>(row).offset + index;

  auto variantType = values._children[0]._children[0].at<uint8_t>(value);
  switch (variantType) {
    case VARIANT_NULL: out += "null"; return;
    case VARIANT_TRUE: out += "true"; return;
    case VARIANT_FALSE: out += "false"; return;
  }
  VariantBytes bytes(_children[3].bytes(row), values._children[0]._children[1].at<uint32_t>(value));

  if (variantType == VARIANT_OBJECT || variantType == VARIANT_ARRAY) {
    bool isObject = variantType == VARIANT_OBJECT;
    out += isObject ? '{' : '[';
    auto count = bytes.takeNumber();
    auto link = count > 0 ? firstLink + bytes.takeNumber() : 0;
    for (uint32_t i = 0; i < count; i++, link++) {
      if (i > 0) out += ',';
      if (isObject) {
        auto name = links._children[0]._children[0].at<uint32_t>(link);
        appendJsonString(names._children[0].bytes(firstName + name), out);
        out += ':';
      }
      appendVariant(row, links._children[0]._children[1].at<uint32_t>(link), out);
    }
    out += isObject ? '}' : ']';
    return;
  }

  // The other values look the same as in a column, so they are read in the same way. They are
  // copied, because they can start anywhere in the bytes, and a number has to be aligned.
  Type type;
  alignas(16) char copy[16] = {};
  std::string_view stored;
  if (variantType == VARIANT_DECIMAL) {
    type.id = DUCKDB_TYPE_DECIMAL;
    type.width = static_cast<uint8_t>(bytes.takeNumber());
    type.scale = static_cast<uint8_t>(bytes.takeNumber());
    type.storage = type.width > 18 ? DUCKDB_TYPE_HUGEINT
      : type.width > 9             ? DUCKDB_TYPE_BIGINT
      : type.width > 4             ? DUCKDB_TYPE_INTEGER
                                   : DUCKDB_TYPE_SMALLINT;
    stored = bytes.take(type.width > 18 ? 16 : type.width > 9 ? 8 : type.width > 4 ? 4 : 2);
  } else {
    auto [id, size] = plainVariantType(variantType);
    type.id = id;
    if (size == 0) {
      auto text = stringOf(bytes.take(bytes.takeNumber()));
      VectorView(type, &text).appendJson(0, out);
      return;
    }
    stored = bytes.take(size);
  }
  std::memcpy(copy, stored.data(), stored.size());
  VectorView(type, copy).appendJson(0, out);
}

} // namespace margelo::nitro::rnduckdb::capi
