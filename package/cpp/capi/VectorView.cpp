#include "VectorView.hpp"
#include <cctype>
#include <charconv>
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

} // namespace

VectorView::VectorView(const Type& type, duckdb_vector vector)
    : _type(type), _validity(duckdb_vector_get_validity(vector)) {
  switch (type.id) {
    case DUCKDB_TYPE_STRUCT:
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
    case DUCKDB_TYPE_INTERVAL:
      appendValue(duckdb_create_interval(at<duckdb_interval>(row)), out);
      break;

    case DUCKDB_TYPE_LIST:
    case DUCKDB_TYPE_ARRAY:
    case DUCKDB_TYPE_MAP:
    case DUCKDB_TYPE_STRUCT:
    case DUCKDB_TYPE_UNION: appendJson(row, out); break;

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

} // namespace margelo::nitro::rnduckdb::capi
