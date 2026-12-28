cmake_minimum_required(VERSION 3.19)
project(RNDuckDB)

set(CMAKE_VERBOSE_MAKEFILE ON)
set(CMAKE_CXX_STANDARD 20)

find_program(NODE_EXECUTABLE node REQUIRED)

# Experimental: link DuckDB from files that are already compiled, instead of compiling it.
set(RNDUCKDB_PREBUILT_DIR "" CACHE PATH "Folder with DuckDB's prebuilt libraries and headers")

# Get DuckDB's source. A change of the version has to run this file again.
set(DUCKDB_SOURCE_DIR "${CMAKE_SOURCE_DIR}/../vendor/duckdb")
set(DUCKDB_INCLUDE_DIR "${DUCKDB_SOURCE_DIR}/src/include")
set(DUCKDB_SOURCE_PIN "${CMAKE_SOURCE_DIR}/../scripts/duckdb-source.json")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  ${DUCKDB_SOURCE_PIN}
  ${CMAKE_SOURCE_DIR}/../scripts/configure-extensions.js
)
if(NOT RNDUCKDB_PREBUILT_DIR)
  execute_process(
    COMMAND ${NODE_EXECUTABLE} ${CMAKE_SOURCE_DIR}/../scripts/fetch-duckdb.js
    RESULT_VARIABLE FETCH_RESULT
  )
else()
  set(FETCH_RESULT 0)
endif()
if(NOT FETCH_RESULT EQUAL 0)
  message(FATAL_ERROR "react-native-duckdb: Could not get DuckDB's source (exit ${FETCH_RESULT})")
endif()

# DuckDB reads its version from Git, which the downloaded source does not have.
file(READ ${DUCKDB_SOURCE_PIN} _duckdb_pin)
string(JSON _duckdb_version GET "${_duckdb_pin}" version)
string(JSON _duckdb_commit GET "${_duckdb_pin}" commit)
set(DUCKDB_EXPLICIT_VERSION "${_duckdb_version}" CACHE STRING "" FORCE)
set(GIT_COMMIT_HASH "${_duckdb_commit}")

# Generate the list of extensions for DuckDB's build.
# APP_ROOT_DIR is passed from build.gradle (rootProject.projectDir.parentFile).
# DUCKDB_EXTENSIONS is set from gradle.properties when Expo config plugin is used.
set(EXT_CONFIG_PATH "${CMAKE_BINARY_DIR}/duckdb-extensions.cmake")
set(CONFIGURE_ARGS
  ${NODE_EXECUTABLE} ${CMAKE_SOURCE_DIR}/../scripts/configure-extensions.js
  --output ${EXT_CONFIG_PATH}
  --app-root ${APP_ROOT_DIR}
)

# When extensions are provided via gradle.properties (Expo managed workflow),
# pass them directly — this overrides package.json discovery.
if(NOT "${DUCKDB_EXTENSIONS}" STREQUAL "")
  list(APPEND CONFIGURE_ARGS --extensions "${DUCKDB_EXTENSIONS}")
endif()

execute_process(
  COMMAND ${CONFIGURE_ARGS}
  RESULT_VARIABLE CONFIGURE_RESULT
)
if(NOT CONFIGURE_RESULT EQUAL 0)
  message(FATAL_ERROR "react-native-duckdb: Extension configuration failed (exit ${CONFIGURE_RESULT})")
endif()

if(RNDUCKDB_PREBUILT_DIR)
  include(${CMAKE_SOURCE_DIR}/prebuilt.cmake)
else()
# DuckDB build options — disable everything we don't need on mobile
set(DUCKDB_EXTENSION_CONFIGS "${EXT_CONFIG_PATH}" CACHE STRING "" FORCE)
# Everything except local_extension_repository, which looks for extensions in the folders of the
# computer that built the app.
set(DUCKDB_CAPABILITIES "httplib loadable_extensions" CACHE STRING "" FORCE)
set(BUILD_SHELL OFF CACHE BOOL "" FORCE)
set(BUILD_UNITTESTS OFF CACHE BOOL "" FORCE)
set(BUILD_BENCHMARKS OFF CACHE BOOL "" FORCE)
set(ENABLE_SANITIZER OFF CACHE BOOL "" FORCE)
set(ENABLE_UBSAN OFF CACHE BOOL "" FORCE)
set(EXTENSION_STATIC_BUILD OFF CACHE BOOL "" FORCE)
set(BUILD_EXTENSIONS_ONLY OFF CACHE BOOL "" FORCE)
set(DUCKDB_EXPLICIT_PLATFORM "android_${ANDROID_ABI}" CACHE STRING "" FORCE)

# Check if httpfs is in the extension config (needs OpenSSL + libcurl)
if(EXISTS "${EXT_CONFIG_PATH}")
  file(READ "${EXT_CONFIG_PATH}" _ext_config_content)
  if(_ext_config_content MATCHES "httpfs")
    # httpfs requires OpenSSL + libcurl.
    message(STATUS "react-native-duckdb: httpfs detected, building OpenSSL + libcurl for ${ANDROID_ABI}")

    # Pass NDK path from build.gradle so the cross-compilation script can find the toolchain
    if(ANDROID_NDK_FOR_HTTPFS)
      set(ENV{ANDROID_NDK_ROOT} "${ANDROID_NDK_FOR_HTTPFS}")
    endif()

    # The CMake in the Android SDK is usually not on the PATH.
    set(ENV{CMAKE} "${CMAKE_COMMAND}")

    set(VENDOR_DIR "${CMAKE_SOURCE_DIR}/../vendor")
    execute_process(
      COMMAND bash "${CMAKE_SOURCE_DIR}/../scripts/build-openssl-curl.sh" android "${ANDROID_ABI}"
      RESULT_VARIABLE _httpfs_deps_result
    )
    if(NOT _httpfs_deps_result EQUAL 0)
      message(FATAL_ERROR "react-native-duckdb: Failed to build OpenSSL/curl for httpfs (${ANDROID_ABI})")
    endif()

    # CMake's FindOpenSSL and FindCURL modules don't reliably locate libs during
    # NDK cross-compilation (sysroot search paths don't include our vendor dir).
    # Spell out every path so DuckDB's httpfs extension links correctly.
    set(OPENSSL_ROOT_DIR "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}" CACHE PATH "" FORCE)
    set(OPENSSL_INCLUDE_DIR "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}/include" CACHE PATH "" FORCE)
    set(OPENSSL_SSL_LIBRARY "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}/lib/libssl.a" CACHE FILEPATH "" FORCE)
    set(OPENSSL_CRYPTO_LIBRARY "${VENDOR_DIR}/openssl/android-${ANDROID_ABI}/lib/libcrypto.a" CACHE FILEPATH "" FORCE)
    set(OPENSSL_USE_STATIC_LIBS TRUE CACHE BOOL "" FORCE)
    set(CURL_ROOT "${VENDOR_DIR}/curl/android-${ANDROID_ABI}" CACHE PATH "" FORCE)
    set(CURL_INCLUDE_DIR "${VENDOR_DIR}/curl/android-${ANDROID_ABI}/include" CACHE PATH "" FORCE)
    set(CURL_LIBRARY "${VENDOR_DIR}/curl/android-${ANDROID_ABI}/lib/libcurl.a" CACHE FILEPATH "" FORCE)
    set(_HTTPFS_ENABLED TRUE)
  endif()
endif()

# Check if VSS extension is in the config — needs aligned_alloc workaround on Android.
# Android Bionic's aligned_alloc requires API level 28+, but we target API 24.
# The usearch library (bundled in duckdb-vss) calls aligned_alloc directly.
# We provide an inline wrapper using posix_memalign (available since API 16).
if(EXISTS "${EXT_CONFIG_PATH}")
  file(READ "${EXT_CONFIG_PATH}" _ext_config_content_vss)
  if(_ext_config_content_vss MATCHES "vss")
    message(STATUS "react-native-duckdb: VSS detected, adding aligned_alloc workaround for Android API ${ANDROID_NATIVE_API_LEVEL}")
    set(_VSS_ENABLED TRUE)
  endif()
endif()

# Always build DuckDB with Release optimizations (-O3 -DNDEBUG), even for debug
# app builds. This matches the iOS behavior where DuckDB.xcframework is always
# pre-built with -DCMAKE_BUILD_TYPE=Release. Without this, AGP maps debug builds
# to CMAKE_BUILD_TYPE=Debug which compiles DuckDB at -O0 — causing ~30x slowdowns.
#
# We use a wrapper subdirectory to scope add_compile_options to DuckDB only.
# The wrapper's add_compile_options(-O3 -DNDEBUG) applies to DuckDB and its
# children but NOT to our RNDuckDB target (which is defined in this file).
add_subdirectory(duckdb-release-wrapper ${CMAKE_CURRENT_BINARY_DIR}/duckdb EXCLUDE_FROM_ALL)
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
get_directory_property(_duckdb_capabilities DIRECTORY ${DUCKDB_SOURCE_DIR}
  DEFINITION DUCKDB_STATICALLY_LINKED_CAPABILITIES)
get_directory_property(_duckdb_extensions DIRECTORY ${DUCKDB_SOURCE_DIR}
  DEFINITION DUCKDB_STATICALLY_LINKED_EXTENSIONS)
set(DUCKDB_MODULE_BASE_DIR ${DUCKDB_SOURCE_DIR})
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
