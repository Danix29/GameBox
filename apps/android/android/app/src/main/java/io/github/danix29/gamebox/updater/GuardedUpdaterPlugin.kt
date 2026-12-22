package io.github.danix29.gamebox.updater

import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import ee.forgr.capacitor_updater.CapacitorUpdaterPlugin

/**
 * First layer of updates: the interface. The library downloads from any https address that the page
 * gives it; this version of the plugin only lets it download the files of our releases.
 */
@CapacitorPlugin(name = "CapacitorUpdater")
class GuardedUpdaterPlugin : CapacitorUpdaterPlugin() {
    @PluginMethod
    override fun download(call: PluginCall) {
        val refusal = ReleaseSource.refusalOfBundle(
            url = call.getString("url").orEmpty(),
            version = call.getString("version").orEmpty(),
            sha256 = call.getString("checksum").orEmpty(),
            // A list of files, each with its own address, that replaces the one in "url".
            hasFileList = call.data.has("manifest"),
        )
        if (refusal != null) return call.reject(refusal, refusal)
        super.download(call)
    }
}
