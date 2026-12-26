#include <fbjni/fbjni.h>
#include <jni.h>
#include "RNDuckDBOnLoad.hpp"
#include "StoragePaths.hpp"

namespace margelo::nitro::rnduckdb {

using namespace facebook;

struct JStoragePaths : jni::JavaClass<JStoragePaths> {
  static constexpr auto kJavaDescriptor = "Lcom/rnduckdb/StoragePaths;";

  static std::string get(const char* name) {
    const auto method = javaClassStatic()->getStaticMethod<jstring()>(name);
    return method(javaClassStatic())->toStdString();
  }
};

const StoragePaths& storagePaths() {
  static const StoragePaths paths = [] {
    const auto files = JStoragePaths::get("files");
    return StoragePaths{files, files, JStoragePaths::get("databases"), JStoragePaths::get("external")};
  }();
  return paths;
}

} // namespace margelo::nitro::rnduckdb

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  const jint version = margelo::nitro::rnduckdb::initialize(vm);
  // Find the class now: on other threads, JNI may not see the app's classes.
  facebook::jni::Environment::ensureCurrentThreadIsAttached();
  margelo::nitro::rnduckdb::JStoragePaths::javaClassStatic();
  return version;
}
