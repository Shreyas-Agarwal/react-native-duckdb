#import <Foundation/Foundation.h>
#import "StoragePaths.hpp"

namespace margelo::nitro::rnduckdb {

static std::string directory(NSSearchPathDirectory name) {
  NSArray<NSString *> *paths = NSSearchPathForDirectoriesInDomains(name, NSUserDomainMask, YES);
  return [paths.firstObject UTF8String];
}

const StoragePaths& storagePaths() {
  static const StoragePaths paths = [] {
    const auto documents = directory(NSDocumentDirectory);
    return StoragePaths{documents, directory(NSLibraryDirectory), documents, ""};
  }();
  return paths;
}

} // namespace margelo::nitro::rnduckdb
