package io.github.danix29.gamebox.updater

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Logger
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import io.github.danix29.gamebox.BuildConfig
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

private const val APK_MAX_BYTES = 200L * 1024 * 1024
private const val APK_TYPE = "application/vnd.android.package-archive"

/** Shared by the two layers of updates: neither downloads what is not in a signed manifest. */
internal val releaseGate = ReleaseGate(BuildConfig.OTA_PUBLIC_KEYS.toList())

/** Second layer of updates: the APK. The first one, the interface, belongs to capacitor-updater. */
@CapacitorPlugin(name = "AppUpdater")
class AppUpdaterPlugin : Plugin() {
    // Plugin calls share one thread; a download there would freeze all the others.
    private val worker = Executors.newSingleThreadExecutor()
    private val downloader = ReleaseDownloader(UrlConnectionClient)
    private val isInstalling = AtomicBoolean(false)

    override fun handleOnDestroy() {
        worker.shutdownNow()
    }

    @PluginMethod
    fun getInfo(call: PluginCall) {
        val info = ownPackage()
        call.resolve(
            JSObject()
                .put("versionCode", PackageInfoCompat.getLongVersionCode(info))
                .put("versionName", info.versionName.orEmpty()),
        )
    }

    /** GitHub does not let web pages read its files, so the app reads the manifest and its signature. It takes no address. */
    @PluginMethod
    fun fetchManifest(call: PluginCall) = run(call) {
        val release = releaseGate.open(downloader)
        call.resolve(JSObject().put("manifest", release.manifest).put("signature", release.signature))
    }

    @PluginMethod
    fun installApk(call: PluginCall) {
        val url = call.getString("url").orEmpty()
        val sha256 = call.getString("sha256").orEmpty()
        if (!ReleaseSource.isApkUrl(url)) return call.reject("invalid_url", "invalid_url")
        if (!ReleaseSource.isSha256(sha256)) return call.reject("invalid_hash", "invalid_hash")
        if (!releaseGate.allows(url, sha256)) return call.reject("bad_signature", "bad_signature")
        if (!isInstalling.compareAndSet(false, true)) return call.reject("busy", "busy")
        run(call) {
            try {
                if (!context.packageManager.canRequestPackageInstalls()) {
                    openInstallPermission()
                    throw UpdateException("permission_needed")
                }
                openInstaller(downloadApk(url, sha256))
                call.resolve()
            } finally {
                isInstalling.set(false)
            }
        }
    }

    private fun downloadApk(url: String, sha256: String): File {
        val folder = File(context.cacheDir, "updates")
        // Also removes the APK of the previous update, which is already installed.
        folder.deleteRecursively()
        if (!folder.mkdirs()) throw UpdateException("storage_failed")
        val apk = File(folder, "GameBox.apk")
        var shown = -1
        downloader.saveVerified(url, sha256, apk, APK_MAX_BYTES) { percent ->
            if (percent != shown) {
                shown = percent
                notifyListeners("downloadProgress", JSObject().put("percent", percent))
            }
        }
        if (!isNewerGameBox(apk)) {
            apk.delete()
            throw UpdateException("wrong_package")
        }
        return apk
    }

    /** Android compares the signatures; this avoids offering to install a different app. */
    private fun isNewerGameBox(apk: File): Boolean {
        val archive = context.packageManager.getPackageArchiveInfo(apk.path, 0) ?: return false
        return archive.packageName == context.packageName &&
            PackageInfoCompat.getLongVersionCode(archive) > PackageInfoCompat.getLongVersionCode(ownPackage())
    }

    private fun openInstaller(apk: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apk)
        open(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, APK_TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
        )
    }

    private fun openInstallPermission() =
        open(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))

    private fun open(intent: Intent) {
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (error: ActivityNotFoundException) {
            throw UpdateException("no_installer", error)
        }
    }

    private fun ownPackage(): PackageInfo = context.packageManager.getPackageInfo(context.packageName, 0)

    private fun run(call: PluginCall, task: () -> Unit) {
        worker.execute {
            try {
                task()
            } catch (error: UpdateException) {
                Logger.warn("AppUpdater", "Update stopped: ${error.code}")
                call.reject(error.code, error.code, error)
            } catch (error: RuntimeException) {
                Logger.error("AppUpdater", "Unexpected failure", error)
                call.reject("unknown", "unknown", error)
            }
        }
    }
}
