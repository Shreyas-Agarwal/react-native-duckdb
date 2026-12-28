cmake_minimum_required(VERSION 3.19)
project(RNDuckDB)

set(CMAKE_VERBOSE_MAKEFILE ON)
set(CMAKE_CXX_STANDARD 20)

find_program(NODE_EXECUTABLE node REQUIRED)

# Finds out which extensions the app wants, and downloads DuckDB's prebuilt libraries for them,
# unless the app builds DuckDB from source. The settings are in the app's package.json, or in
# gradle.properties when the Expo config plugin is used, which build.gradle passes on.
# APP_ROOT_DIR is passed from build.gradle (rootProject.projectDir.parentFile).
set(_settings "${CMAKE_BINARY_DIR}/duckdb-settings.cmake")
execute_process(
  COMMAND ${NODE_EXECUTABLE} ${CMAKE_SOURCE_DIR}/../scripts/fetch-prebuilt.js
    --platform "android-${ANDROID_ABI}"
    --output "${_settings}"
    --app-root "${APP_ROOT_DIR}"
    --extensions "${DUCKDB_EXTENSIONS}"
    --build-from-source "${RNDUCKDB_BUILD_FROM_SOURCE}"
    --download-url "${RNDUCKDB_DOWNLOAD_URL}"
  RESULT_VARIABLE _settings_result
)
if(NOT _settings_result EQUAL 0)
  message(FATAL_ERROR "zugvogel: Could not get DuckDB, see the message above")
endif()
include("${_settings}")

if(RNDUCKDB_PREBUILT_DIR)
  include(${CMAKE_SOURCE_DIR}/prebuilt.cmake)
else()
  include(${CMAKE_SOURCE_DIR}/source.cmake)
endif()

# Our library source files. CONFIGURE_DEPENDS makes a build notice new files.
file(GLOB_RECURSE cpp_files RELATIVE ${CMAKE_SOURCE_DIR} CONFIGURE_DEPENDS
  "../cpp/**.cpp"
  "cpp-adapter.cpp"
  "CaCertificates.cpp"
)

# Strict warnings for our own code only, not for what nitrogen generates.
# They stop the build in our CI, but never in an app: a newer compiler may warn about more.
option(RNDUCKDB_WARNINGS_AS_ERRORS "Fail the build on a warning in our C++ code" OFF)
set(_our_warnings -Wall -Wextra)
if(RNDUCKDB_WARNINGS_AS_ERRORS)
  list(APPEND _our_warnings -Werror)
endif()
set_source_files_properties(${cpp_files} PROPERTIES COMPILE_OPTIONS "${_our_warnings}")

# Hides the functions that DuckDB may remove from its C API, except from the one file that includes
# DuckDB's C++ headers, which need them.
set(_capi_files ${cpp_files})
list(FILTER _capi_files EXCLUDE REGEX "/cpp/profiling\\.cpp$")
set_source_files_properties(${_capi_files} PROPERTIES COMPILE_DEFINITIONS DUCKDB_API_NO_DEPRECATED)

add_library(${CMAKE_PROJECT_NAME} SHARED ${cpp_files})

include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/RNDuckDB+autolinking.cmake)

# Include paths: DuckDB source headers + our C++ code
# DuckDB's are system headers, so the compiler does not warn about them.
target_include_directories(${CMAKE_PROJECT_NAME} PRIVATE
  ${CMAKE_SOURCE_DIR}/../cpp
)
target_include_directories(${CMAKE_PROJECT_NAME} SYSTEM PRIVATE
  ${DUCKDB_INCLUDE_DIR}
  $<TARGET_PROPERTY:duckdb_static,INTERFACE_INCLUDE_DIRECTORIES>
)

set_target_properties(
  ${CMAKE_PROJECT_NAME} PROPERTIES
  CXX_STANDARD ${CMAKE_CXX_STANDARD}
  CXX_EXTENSIONS OFF
  POSITION_INDEPENDENT_CODE ON
)

# Do not export the symbols of DuckDB and the other static libraries, and drop code that
# nothing uses. JNI_OnLoad is in our own source files, so it stays exported.
target_link_options(${CMAKE_PROJECT_NAME} PRIVATE
  -Wl,--exclude-libs,ALL
  -Wl,--gc-sections
)

find_package(ReactAndroid REQUIRED CONFIG)
find_package(fbjni REQUIRED CONFIG)
find_library(LOG_LIB log)

# The extensions, and a generated file with the function that registers them, which Database.cpp
# calls (EXPLICIT). They go before DuckDB, because they use it.
if(RNDUCKDB_PREBUILT_DIR)
  rnduckdb_link_prebuilt_extensions(${CMAKE_PROJECT_NAME})
else()
  duckdb_link_extensions(${CMAKE_PROJECT_NAME} EXPLICIT
    ${_duckdb_capabilities} ${_duckdb_extensions})
endif()

target_link_libraries(
  ${CMAKE_PROJECT_NAME}
  duckdb_static
  ${LOG_LIB}
  android
  fbjni::fbjni
  ReactAndroid::jsi
)

# Link vendor OpenSSL + libcurl static libs into our .so when httpfs is enabled.
# DuckDB's httpfs extension references OpenSSL/curl symbols but doesn't link them
# itself — the consuming library (us) must provide them at final link time.
if(_HTTPFS_ENABLED)
  target_compile_definitions(${CMAKE_PROJECT_NAME} PRIVATE RNDUCKDB_HTTPFS)
  find_library(ZLIB_LIB z)
  target_link_libraries(${CMAKE_PROJECT_NAME}
    ${OPENSSL_SSL_LIBRARY}
    ${OPENSSL_CRYPTO_LIBRARY}
    ${CURL_LIBRARY}
    ${ZLIB_LIB}
  )
endif()

if (REACTNATIVE_MERGED_SO OR ReactAndroid_VERSION_MINOR GREATER_EQUAL 76)
  target_link_libraries(
    ${CMAKE_PROJECT_NAME}
    ReactAndroid::reactnative
  )
else()
  target_link_libraries(
    ${CMAKE_PROJECT_NAME}
    ReactAndroid::turbomodulejsijni
    ReactAndroid::react_nativemodule_core
  )
endif()

target_compile_options(
  ${CMAKE_PROJECT_NAME}
  PRIVATE
  -fexceptions
  -frtti
  -O2
  -DONANDROID
)
