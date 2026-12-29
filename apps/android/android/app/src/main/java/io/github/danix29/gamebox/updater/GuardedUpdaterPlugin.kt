package io.github.danix29.gamebox.updater

import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import ee.forgr.capacitor_updater.CapacitorUpdaterPlugin

/**
 * First layer of updates: the interface. The library downloads from any https address that the page
 * gives it; this version of the plugin only lets it download the files of a release signed by us.
 */
@CapacitorPlugin(name = "CapacitorUpdater")
class GuardedUpdaterPlugin : CapacitorUpdaterPlugin() {
    @PluginMethod
    override fun download(call: PluginCall) {
        val url = call.getString("url").orEmpty()
        val sha256 = call.getString("checksum").orEmpty()
        val refusal = ReleaseSource.refusalOfBundle(
            url = url,
            version = call.getString("version").orEmpty(),
            sha256 = sha256,
            // A list of files, each with its own address, that replaces the one in "url".
            hasFileList = call.data.has("manifest"),
        ) ?: if (releaseGate.allows(url, sha256)) null else "bad_signature"
        if (refusal != null) return call.reject(refusal, refusal)
        super.download(call)
    }
}
