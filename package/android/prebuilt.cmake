# Links DuckDB from prebuilt pieces: DuckDB itself, and one library per extension.
#
#   <folder>/include                          DuckDB's headers
#   <folder>/static_extension_loader.c.in     DuckDB's template for the list of built-in extensions
#   <folder>/<processor type>/lib*.a

set(DUCKDB_INCLUDE_DIR "${RNDUCKDB_PREBUILT_DIR}/include")
set(_pieces "${RNDUCKDB_PREBUILT_DIR}/${ANDROID_ABI}")

function(rnduckdb_import NAME FILE)
  if(NOT EXISTS "${_pieces}/${FILE}")
    message(FATAL_ERROR "react-native-duckdb: ${FILE} is not prebuilt for ${ANDROID_ABI}")
  endif()
  add_library(${NAME} STATIC IMPORTED)
  set_target_properties(${NAME} PROPERTIES IMPORTED_LOCATION "${_pieces}/${FILE}")
endfunction()

rnduckdb_import(duckdb_static libduckdb_static.a)
rnduckdb_import(duckdb_mbedtls libduckdb_mbedtls.a)
rnduckdb_import(duckdb_zstd libduckdb_zstd.a)
set_target_properties(duckdb_static PROPERTIES
  INTERFACE_INCLUDE_DIRECTORIES "${RNDUCKDB_PREBUILT_DIR}/include"
  INTERFACE_LINK_LIBRARIES "duckdb_mbedtls;duckdb_zstd;dl;m;atomic"
)

file(STRINGS "${EXT_CONFIG_PATH}" _extension_line REGEX "^# Extensions: ")
string(REGEX REPLACE "^# Extensions: " "" _extensions "${_extension_line}")
string(REPLACE ", " ";" _extensions "${_extensions}")

# Registered like extensions, without being any.
rnduckdb_import(duckdb_httplib libduckdb_httplib.a)
rnduckdb_import(duckdb_loadable_extensions libduckdb_loadable_extensions.a)
foreach(_name IN LISTS _extensions)
  rnduckdb_import(${_name}_extension lib${_name}_extension.a)
endforeach()

if("httpfs" IN_LIST _extensions)
  set(_HTTPFS_ENABLED TRUE)
  set(OPENSSL_SSL_LIBRARY "${_pieces}/libssl.a")
  set(OPENSSL_CRYPTO_LIBRARY "${_pieces}/libcrypto.a")
  set(CURL_LIBRARY "${_pieces}/libcurl.a")
endif()

# The list of built-in extensions depends on the app, so it cannot be prebuilt.
function(rnduckdb_link_prebuilt_extensions TARGET)
  set(DESCRIBE_DECLARATIONS "")
  set(DESCRIBE_REGISTRATIONS "")
  set(_names httplib loadable_extensions ${_extensions})
  foreach(_name IN LISTS _names)
    string(APPEND DESCRIBE_DECLARATIONS "int32_t duckdb_extension_${_name}_describe(duckdb_extension_descriptor *descriptor);\n")
    string(APPEND DESCRIBE_REGISTRATIONS "\tif (duckdb_register_static_extension(duckdb_extension_${_name}_describe) != 0) {\n\t\tresult = 1;\n\t}\n")
    if(TARGET ${_name}_extension)
      target_link_libraries(${TARGET} ${_name}_extension)
    else()
      target_link_libraries(${TARGET} duckdb_${_name})
    endif()
  endforeach()
  string(REPLACE ";" " " LINK_EXTENSION_LIST "${_names}")
  set(_loader "${CMAKE_CURRENT_BINARY_DIR}/${TARGET}_static_extension_loader.c")
  configure_file("${RNDUCKDB_PREBUILT_DIR}/static_extension_loader.c.in" "${_loader}" @ONLY)
  target_sources(${TARGET} PRIVATE "${_loader}")
endfunction()
