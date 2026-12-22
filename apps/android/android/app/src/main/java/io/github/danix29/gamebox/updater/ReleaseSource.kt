package io.github.danix29.gamebox.updater

import java.net.URI
import java.net.URISyntaxException

/**
 * The only addresses this app downloads from. The page checks the same in
 * packages/core/src/updates.ts, but what arrives from the page is not trusted here.
 */
object ReleaseSource {
    const val MANIFEST_URL = "https://github.com/Danix29/GameBox/releases/latest/download/ota-manifest.json"

    // Digits are spelled out because on Android \d also matches other alphabets.
    private val APK_URL = Regex(
        "https://github\\.com/Danix29/GameBox/releases/download/" +
            "v[0-9]{1,4}\\.[0-9]{1,2}\\.[0-9]{1,2}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}\\.apk",
    )
    private val SHA256 = Regex("[0-9a-f]{64}")

    /** GitHub answers a download with a redirect to one of its own file servers. */
    private val HOSTS = setOf(
        "github.com",
        "release-assets.githubusercontent.com",
        "objects.githubusercontent.com",
    )

    fun isApkUrl(url: String) = APK_URL.matches(url)

    fun isSha256(hash: String) = SHA256.matches(hash)

    fun canFollow(url: String): Boolean = try {
        val uri = URI(url)
        uri.scheme == "https" && uri.host in HOSTS && uri.port == -1 && uri.rawUserInfo == null
    } catch (_: URISyntaxException) {
        false
    }
}
