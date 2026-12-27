package com.rnduckdbexample

import android.os.Debug
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.rnduckdbexample.specs.NativeHeapMemorySpec
import kotlin.concurrent.thread

/**
 * Measures memory for the benchmarks.
 *
 * It counts what is allocated, and not what Android has assigned to the app. Android keeps freed
 * memory assigned for a while, so there a second query would seem to need less than the first.
 */
class HeapMemoryModule(context: ReactApplicationContext) : NativeHeapMemorySpec(context) {

  private class Watcher {
    @Volatile private var isRunning = true
    private var peak = Debug.getNativeHeapAllocatedSize()
    private val thread =
      thread(name = "HeapMemory") {
        while (isRunning) {
          peak = maxOf(peak, Debug.getNativeHeapAllocatedSize())
          Thread.sleep(0, 200_000)
        }
      }

    fun stop(): Long {
      isRunning = false
      thread.join()
      return maxOf(peak, Debug.getNativeHeapAllocatedSize())
    }
  }

  private var watcher: Watcher? = null

  override fun allocated(): Double = Debug.getNativeHeapAllocatedSize().toDouble()

  override fun startWatching() {
    watcher?.stop()
    watcher = Watcher()
  }

  override fun stopWatching(): Double {
    val peak = checkNotNull(watcher) { "startWatching() was not called" }.stop()
    watcher = null
    return peak.toDouble()
  }

  override fun invalidate() {
    watcher?.stop()
    super.invalidate()
  }
}

class HeapMemoryPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == NativeHeapMemorySpec.NAME) HeapMemoryModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    val name = NativeHeapMemorySpec.NAME
    mapOf(
      name to
        ReactModuleInfo(
          name = name,
          className = name,
          canOverrideExistingModule = false,
          needsEagerInit = false,
          isCxxModule = false,
          isTurboModule = true,
        )
    )
  }
}
