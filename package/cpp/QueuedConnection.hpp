#pragma once

#include "capi/Connection.hpp"
#include <atomic>
#include <chrono>
#include <cstdint>
#include <exception>
#include <functional>
#include <future>
#include <memory>
#include <mutex>
#include <optional>
#include <queue>
#include <stdexcept>
#include <thread>
#include <utility>
#include <NitroModules/Promise.hpp>
#include <NitroModules/ThreadPool.hpp>

namespace margelo::nitro::rnduckdb {

// A DuckDB connection that does one call at a time, in the order the calls were made.
//
// Most calls take several steps in DuckDB, such as preparing a query and then running it. DuckDB
// only locks the connection for each step, so another call in between would break the first one.
//
// This is a queue and not a mutex, because a mutex keeps no order, and because every waiting call
// would hold one of the few background threads that all Nitro modules in the app share.
class QueuedConnection {
public:
  // What a call gets while it has the connection to itself.
  class Turn {
  public:
    capi::Connection& con;

    // cancel() also interrupts what runs in DuckDB, so this is only for between the steps.
    bool isCancelled() const { return _queue._cancelled; }

    void throwIfCancelled() const {
      if (isCancelled()) throw std::runtime_error("[DuckDB] INTERRUPT Error: Interrupted!");
    }

    // Runs a step that has to finish once it has started, such as a rollback. If cancel() is
    // called meanwhile, only isCancelled() changes.
    template <typename TStep>
    auto runUninterrupted(TStep step) const {
      _queue.setCanInterrupt(false);
      struct AllowAgain {
        QueuedConnection& queue;
        ~AllowAgain() { queue.setCanInterrupt(true); }
      } allowAgainAfterwards{_queue};
      return step();
    }

  private:
    friend class QueuedConnection;
    explicit Turn(QueuedConnection& queue) : con(queue._con), _queue(queue) {}
    QueuedConnection& _queue;
  };

  explicit QueuedConnection(const capi::Database& db)
      : _con(db), _state(std::make_shared<State>(&_con)) {}

  ~QueuedConnection() {
    std::lock_guard<std::mutex> lock(_state->mutex);
    _state->con = nullptr;
  }

  QueuedConnection(const QueuedConnection&) = delete;
  QueuedConnection& operator=(const QueuedConnection&) = delete;

  // Waits for the calls made before this one, then runs `work` on the current thread.
  template <typename TWork>
  auto run(TWork work) {
    // Shared, because the thread that sets it may still use it when this one has moved on.
    auto ready = std::make_shared<std::promise<void>>();
    auto waiting = ready->get_future();
    takeTurn([ready]() { ready->set_value(); });
    waiting.wait();

    struct EndTurn {
      QueuedConnection& connection;
      ~EndTurn() { connection.endTurn(); }
    } endTurnAfterwards{*this};
    Turn turn(*this);
    return work(turn);
  }

  // Runs `work` on a background thread, once the calls made before this one are done.
  //
  // Like runInBackground(), it shares the connection and closes it before the promise settles, if
  // nothing else uses it by then.
  template <typename TResult, typename TWork>
  static std::shared_ptr<Promise<TResult>> runInBackground(
      std::shared_ptr<QueuedConnection> connection, TWork work) {
    auto promise = Promise<TResult>::create();
    auto& queue = *connection;
    queue.takeTurn([connection = std::move(connection), work = std::move(work), promise]() mutable {
      ThreadPool::shared().run(
        [connection = std::move(connection), work = std::move(work), promise]() mutable {
          std::optional<TResult> result;
          std::exception_ptr error;
          {
            // Moved here, so that what it holds, such as a statement, is gone by the end.
            TWork currentWork = std::move(work);
            Turn turn(*connection);
            try {
              turn.throwIfCancelled();
              result = currentWork(turn);
            } catch (...) {
              error = std::current_exception();
            }
          }
          connection->endTurn();
          connection.reset();
          if (error) {
            promise->reject(error);
          } else {
            promise->resolve(std::move(*result));
          }
        });
    });
    return promise;
  }

  // Stops the call whose turn it is, even if its thread has not started yet. Calls that are still
  // waiting are not affected.
  void cancel() {
    // Under the lock, so that it cannot hit the next call instead.
    std::lock_guard<std::mutex> lock(_state->mutex);
    if (!_busy || _cancelled) return;
    _cancelled = true;
    _state->interrupt();

    // DuckDB forgets an interrupt that comes just before a query starts, and does not say when it
    // has started. So interrupt again until the call has ended. This does not hold the connection,
    // because that would keep the database open.
    std::thread([state = _state, turn = _state->turn]() {
      while (true) {
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
        std::lock_guard<std::mutex> lock(state->mutex);
        if (!state->con || state->turn != turn) return;
        state->interrupt();
      }
    }).detach();
  }

private:
  // What cancel() needs. It can outlive the connection.
  struct State {
    explicit State(capi::Connection* connection) : con(connection) {}

    // The caller must hold the mutex.
    void interrupt() {
      if (canInterrupt) con->interrupt();
    }

    std::mutex mutex;
    capi::Connection* con;
    bool canInterrupt = true;
    // Goes up when a turn ends.
    uint64_t turn = 0;
  };

  void setCanInterrupt(bool canInterrupt) {
    // Waits for a cancel() that has started, so that its interrupt cannot arrive later.
    std::lock_guard<std::mutex> lock(_state->mutex);
    _state->canInterrupt = canInterrupt;
  }

  // Calls `start` when it is this call's turn: right now, or later on the thread that ends the
  // turn before it.
  void takeTurn(std::function<void()> start) {
    {
      std::lock_guard<std::mutex> lock(_state->mutex);
      if (_busy) {
        _waiting.push(std::move(start));
        return;
      }
      _busy = true;
      _cancelled = false;
    }
    start();
  }

  void endTurn() {
    std::function<void()> startNext;
    {
      std::lock_guard<std::mutex> lock(_state->mutex);
      _state->turn++;
      if (_waiting.empty()) {
        _busy = false;
        return;
      }
      startNext = std::move(_waiting.front());
      _waiting.pop();
      _cancelled = false;
    }
    startNext();
  }

  capi::Connection _con;
  const std::shared_ptr<State> _state;
  std::queue<std::function<void()>> _waiting;
  bool _busy = false;
  std::atomic<bool> _cancelled = false;
};

} // namespace margelo::nitro::rnduckdb
