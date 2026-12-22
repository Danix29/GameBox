package io.github.danix29.gamebox

import com.getcapacitor.Plugin
import com.getcapacitor.PluginLoadException
import ee.forgr.capacitor_updater.CapacitorUpdaterPlugin
import io.github.danix29.gamebox.updater.GuardedUpdaterPlugin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.fail
import org.junit.Test

private class OtherPlugin : Plugin()

class PluginListTest {
    @Test
    fun `puts the guarded updater in the place of the library's one`() {
        val plugins = pluginsOf({ listOf(OtherPlugin::class.java, CapacitorUpdaterPlugin::class.java) }) { fail() }
        assertEquals(listOf(OtherPlugin::class.java, GuardedUpdaterPlugin::class.java), plugins)
    }

    @Test
    fun `opens with the guarded updater when the list is missing or broken`() {
        val missing = PluginLoadException("Could not load capacitor.plugins.json")
        val reported = mutableListOf<PluginLoadException>()
        assertEquals(listOf(GuardedUpdaterPlugin::class.java), pluginsOf({ throw missing }, reported::add))
        assertEquals(listOf(missing), reported)
    }

    @Test
    fun `does not hide any other error`() {
        assertThrows(IllegalStateException::class.java) { pluginsOf({ error("a bug") }) { fail() } }
    }
}
