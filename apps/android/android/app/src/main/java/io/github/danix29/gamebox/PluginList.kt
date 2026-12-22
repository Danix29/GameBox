package io.github.danix29.gamebox

import com.getcapacitor.Plugin
import com.getcapacitor.PluginLoadException
import ee.forgr.capacitor_updater.CapacitorUpdaterPlugin
import io.github.danix29.gamebox.updater.GuardedUpdaterPlugin

/** Without the list of the build the app still opens, and can still receive the version that fixes it. */
private val FALLBACK: List<Class<out Plugin>> = listOf(GuardedUpdaterPlugin::class.java)

/** The plugins of the build, with ours in the place of the library's updater. */
internal fun pluginsOf(load: () -> List<Class<out Plugin>>, onError: (PluginLoadException) -> Unit): List<Class<out Plugin>> =
    try {
        load().map { if (it == CapacitorUpdaterPlugin::class.java) GuardedUpdaterPlugin::class.java else it }
    } catch (error: PluginLoadException) {
        onError(error)
        FALLBACK
    }
