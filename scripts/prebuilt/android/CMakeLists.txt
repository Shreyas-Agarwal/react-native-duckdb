# Compiles DuckDB and the extensions of the example app, which are the ones our on-device tests
# cover, and puts them in <build folder>/pieces: one folder for DuckDB, and one per extension.
# Uses the same settings as a build from source in an app. See docs/prebuilt.md.
cmake_minimum_required(VERSION 3.19)
project(DuckDBPrebuilt)

set(CMAKE_CXX_STANDARD 20)
find_program(NODE_EXECUTABLE node REQUIRED)

set(APP_ROOT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../example")
set(ANDROID_NDK_FOR_HTTPFS "${ANDROID_NDK}")
include(${CMAKE_CURRENT_SOURCE_DIR}/../../../package/android/source.cmake)

add_custom_target(pieces ALL)

# Copies libraries to the folder of a piece, without debug information. Takes targets and files.
function(add_piece PIECE)
  set(_folder "${CMAKE_BINARY_DIR}/pieces/${PIECE}")
  set(_commands "")
  foreach(_library IN LISTS ARGN)
    if(TARGET ${_library})
      list(APPEND _commands COMMAND ${CMAKE_STRIP} --strip-debug
        -o "${_folder}/$<TARGET_FILE_NAME:${_library}>" "$<TARGET_FILE:${_library}>")
    else()
      get_filename_component(_name "${_library}" NAME)
      list(APPEND _commands COMMAND ${CMAKE_STRIP} --strip-debug -o "${_folder}/${_name}" "${_library}")
    endif()
  endforeach()
  add_custom_target(piece_${PIECE}
    COMMAND ${CMAKE_COMMAND} -E make_directory "${_folder}"
    ${_commands}
    DEPENDS ${ARGN}
    VERBATIM)
  add_dependencies(pieces piece_${PIECE})
endfunction()

add_piece(duckdb duckdb_static duckdb_mbedtls duckdb_zstd duckdb_httplib duckdb_loadable_extensions)
foreach(_extension IN LISTS _duckdb_extensions)
  if(_extension STREQUAL "httpfs")
    add_piece(httpfs httpfs_extension
      ${OPENSSL_SSL_LIBRARY} ${OPENSSL_CRYPTO_LIBRARY} ${CURL_LIBRARY})
  else()
    add_piece(${_extension} ${_extension}_extension)
  endif()
endforeach()
