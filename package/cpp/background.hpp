#pragma once

#include <exception>
#include <memory>
#include <optional>
#include <utility>
#include <NitroModules/Promise.hpp>

namespace margelo::nitro::rnduckdb {

// Runs `work` on a background thread with something it needs to stay open, such as a connection.
//
// The task shares the resource and never holds the object JavaScript sees, so that object can be
// closed or garbage collected at any time. If it was, the task closes the resource, and does so
// before the promise settles: a file is really closed once `await` returns.
template <typename TResult, typename TResource, typename TWork>
std::shared_ptr<Promise<TResult>> runInBackground(std::shared_ptr<TResource> resource, TWork work) {
  return Promise<TResult>::async(
    [resource = std::move(resource), work = std::move(work)]() mutable -> TResult {
      std::optional<TResult> result;
      std::exception_ptr error;
      try {
        result = work(*resource);
      } catch (...) {
        error = std::current_exception();
      }
      // Not while an exception is passing through: DuckDB then skips part of closing.
      resource.reset();
      if (error) std::rethrow_exception(error);
      return std::move(*result);
    });
}

} // namespace margelo::nitro::rnduckdb
