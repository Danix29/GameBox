package io.github.danix29.gamebox.scanner

import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Logger
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "AppScanner")
class AppScannerPlugin : Plugin() {
    @PluginMethod
    fun scanInstalledGames(call: PluginCall) {
        val includeUserApps = call.getBoolean("includeUserApps", false) ?: false
        try {
            val packages = context.packageManager
            val games = GameFilter(context.packageName, PackageDetails(packages))
                .select(readInstalledApps(packages), includeUserApps)
            val apps = JSArray()
            games.forEach { apps.put(it.toJson()) }
            call.resolve(JSObject().put("apps", apps))
        } catch (error: RuntimeException) {
            // The package manager fails like this when a phone has too many apps for one answer.
            Logger.error("AppScanner", "The installed apps could not be read", error)
            call.reject("scan_failed", "scan_failed", error)
        }
    }

    private fun readInstalledApps(packages: PackageManager): List<InstalledApp> {
        val installed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packages.getInstalledPackages(PackageManager.PackageInfoFlags.of(0))
        } else {
            packages.getInstalledPackages(0)
        }
        return installed.mapNotNull { info -> info.applicationInfo?.let { toInstalledApp(info, it) } }
    }

    private fun toInstalledApp(info: PackageInfo, app: ApplicationInfo) = InstalledApp(
        packageName = info.packageName,
        versionName = info.versionName,
        isSystem = app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0,
        isGame = app.category == ApplicationInfo.CATEGORY_GAME || hasOldGameFlag(app),
    )

    /** What games declared before categories existed. Some still do. */
    @Suppress("DEPRECATION")
    private fun hasOldGameFlag(app: ApplicationInfo) = app.flags and ApplicationInfo.FLAG_IS_GAME != 0

    private fun ScannedApp.toJson() = JSObject()
        .put("packageName", packageName)
        .put("label", label)
        .put("versionName", versionName)
        .put("confidence", confidence.id)

    private class PackageDetails(private val packages: PackageManager) : AppDetails {
        override fun labelOf(packageName: String): String = try {
            packages.getApplicationLabel(packages.getApplicationInfo(packageName, 0)).toString()
        } catch (_: PackageManager.NameNotFoundException) {
            // Uninstalled in the middle of the scan.
            packageName
        }

        override fun canBeOpened(packageName: String) = packages.getLaunchIntentForPackage(packageName) != null
    }
}
