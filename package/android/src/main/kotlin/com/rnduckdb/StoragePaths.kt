package com.rnduckdb

import android.content.Context
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.NitroModules

/** The app's directories. Called from C++, see `cpp-adapter.cpp`. */
@DoNotStrip
internal object StoragePaths {
    private val context: Context
        get() = NitroModules.applicationContext
            ?: throw IllegalStateException("[DuckDB] Cannot find the app's directories: React Native has not started yet")

    @JvmStatic
    @DoNotStrip
    fun files(): String = context.filesDir.absolutePath

    @JvmStatic
    @DoNotStrip
    fun databases(): String = context.getDatabasePath("x").parentFile?.absolutePath ?: files()

    /** Empty if the device has no external storage. */
    @JvmStatic
    @DoNotStrip
    fun external(): String = context.getExternalFilesDir(null)?.absolutePath ?: ""
}
