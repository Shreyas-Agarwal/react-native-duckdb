# Links DuckDB from the prebuilt libraries that fetch-prebuilt.js downloaded: DuckDB itself, and one
# folder per extension. Each folder is a file of the release, unpacked.
#
#   <folder>/headers/include                       DuckDB's headers
#   <folder>/headers/static_extension_loader.c.in  DuckDB's template for the list of built-in extensions
#   <folder>/android-<processor type>-duckdb       DuckDB
#   <folder>/android-<processor type>-<extension>  One extension, and what only that one needs

if(ANDROID_NDK_REVISION VERSION_LESS RNDUCKDB_PREBUILT_NDK)
  message(FATAL_ERROR
    "zugvogel requires NDK ${RNDUCKDB_PREBUILT_NDK} or newer, but this app uses "
    "${ANDROID_NDK_REVISION}. Set this in android/build.gradle:\n"
    "  ndkVersion = \"${RNDUCKDB_PREBUILT_NDK}\"")
endif()

# Makes CMake run again, and so download them again, if somebody deletes the shared folder.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  ${CMAKE_CURRENT_LIST_DIR}/../scripts/fetch-prebuilt.js
  ${CMAKE_CURRENT_LIST_DIR}/../scripts/duckdb-prebuilt.json
  ${RNDUCKDB_PREBUILT_MARKERS}
)

set(DUCKDB_INCLUDE_DIR "${RNDUCKDB_PREBUILT_DIR}/headers/include")
set(_pieces "${RNDUCKDB_PREBUILT_DIR}/android-${ANDROID_ABI}")

function(rnduckdb_import NAME FILE)
  if(NOT EXISTS "${_pieces}-${FILE}")
    message(FATAL_ERROR "zugvogel: ${_pieces}-${FILE} is missing. Delete ${RNDUCKDB_PREBUILT_DIR} and build again.")
  endif()
  add_library(${NAME} STATIC IMPORTED)
  set_target_properties(${NAME} PROPERTIES IMPORTED_LOCATION "${_pieces}-${FILE}")
endfunction()

rnduckdb_import(duckdb_static duckdb/libduckdb_static.a)
rnduckdb_import(duckdb_mbedtls duckdb/libduckdb_mbedtls.a)
rnduckdb_import(duckdb_zstd duckdb/libduckdb_zstd.a)
set_target_properties(duckdb_static PROPERTIES
  INTERFACE_INCLUDE_DIRECTORIES "${DUCKDB_INCLUDE_DIR}"
  INTERFACE_LINK_LIBRARIES "duckdb_mbedtls;duckdb_zstd;dl;m;atomic"
)

# Registered like extensions, without being any.
rnduckdb_import(duckdb_httplib duckdb/libduckdb_httplib.a)
rnduckdb_import(duckdb_loadable_extensions duckdb/libduckdb_loadable_extensions.a)
foreach(_name IN LISTS RNDUCKDB_PREBUILT_EXTENSIONS)
  rnduckdb_import(${_name}_extension ${_name}/lib${_name}_extension.a)
endforeach()

if("httpfs" IN_LIST RNDUCKDB_PREBUILT_EXTENSIONS)
  set(_HTTPFS_ENABLED TRUE)
  set(OPENSSL_SSL_LIBRARY "${_pieces}-httpfs/libssl.a")
  set(OPENSSL_CRYPTO_LIBRARY "${_pieces}-httpfs/libcrypto.a")
  set(CURL_LIBRARY "${_pieces}-httpfs/libcurl.a")
endif()

# The list of built-in extensions depends on the app, so it cannot be prebuilt.
function(rnduckdb_link_prebuilt_extensions TARGET)
  set(DESCRIBE_DECLARATIONS "")
  set(DESCRIBE_REGISTRATIONS "")
  set(_names httplib loadable_extensions ${RNDUCKDB_PREBUILT_EXTENSIONS})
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
  configure_file("${RNDUCKDB_PREBUILT_DIR}/headers/static_extension_loader.c.in" "${_loader}" @ONLY)
  target_sources(${TARGET} PRIVATE "${_loader}")
endfunction()
