package io.github.danix29.gamebox.updater

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val RELEASE = "https://github.com/Danix29/GameBox/releases/download/v0.6.0"

class ReleaseSourceTest {
    @Test
    fun `accepts the APK of our releases`() {
        assertTrue(ReleaseSource.isApkUrl("$RELEASE/GameBox-0.6.0.apk"))
        assertTrue(ReleaseSource.isApkUrl("https://github.com/Danix29/GameBox/releases/download/v12.0.10/a.apk"))
    }

    @Test
    fun `refuses any other address`() {
        val refused = listOf(
            "",
            "$RELEASE/web-bundle.zip",
            "$RELEASE/GameBox.apk?x=1",
            "$RELEASE/GameBox.apk#x",
            "$RELEASE/GameBox.apk\n",
            " $RELEASE/GameBox.apk",
            "$RELEASE/../v0.1.0/GameBox.apk",
            "$RELEASE/%2e%2e/GameBox.apk",
            RELEASE.replace("https", "http") + "/GameBox.apk",
            RELEASE.replace("github.com", "github.com.evil.example") + "/GameBox.apk",
            RELEASE.replace("github.com", "github.com@evil.example") + "/GameBox.apk",
            RELEASE.replace("github.com", "github.com:444") + "/GameBox.apk",
            RELEASE.replace("Danix29", "evil") + "/GameBox.apk",
            RELEASE.replace("GameBox", "GameBox-evil") + "/GameBox.apk",
            RELEASE.replace("v0.6.0", "v٠.٦.٠") + "/GameBox.apk",
            "https://evil.example/?$RELEASE/GameBox.apk",
            "file:///sdcard/GameBox.apk",
            "content://evil/GameBox.apk",
        )
        for (url in refused) assertFalse(url, ReleaseSource.isApkUrl(url))
    }

    @Test
    fun `accepts the interface of the release that it names`() {
        assertTrue(ReleaseSource.isBundleUrl("$RELEASE/web-bundle.zip", "0.6.0"))
        assertFalse(ReleaseSource.isBundleUrl("$RELEASE/web-bundle.zip", "0.7.0"))
        assertFalse(ReleaseSource.isBundleUrl("$RELEASE/web-bundle.zip", ""))
    }

    @Test
    fun `refuses an interface from any other address`() {
        val refused = listOf(
            "",
            "$RELEASE/GameBox-0.6.0.apk",
            "$RELEASE/web-bundle.zip?x=1",
            "$RELEASE/web-bundle.zip#x",
            "$RELEASE/web-bundle.zip\n",
            "$RELEASE/../v0.1.0/web-bundle.zip",
            RELEASE.replace("https", "http") + "/web-bundle.zip",
            RELEASE.replace("github.com", "github.com.evil.example") + "/web-bundle.zip",
            RELEASE.replace("github.com", "github.com@evil.example") + "/web-bundle.zip",
            RELEASE.replace("github.com", "github.com:444") + "/web-bundle.zip",
            RELEASE.replace("Danix29", "evil") + "/web-bundle.zip",
            "https://evil.example/web-bundle.zip",
            "https://evil.example/?$RELEASE/web-bundle.zip",
            "http://localhost/web-bundle.zip",
        )
        for (url in refused) assertFalse(url, ReleaseSource.isBundleUrl(url, "0.6.0"))
    }

    @Test
    fun `an interface needs our address, its hash and no list of files`() {
        val hash = "a1".repeat(32)
        val url = "$RELEASE/web-bundle.zip"
        assertNull(ReleaseSource.refusalOfBundle(url, "0.6.0", hash, hasFileList = false))
        assertEquals("invalid_url", ReleaseSource.refusalOfBundle(url, "0.6.0", hash, hasFileList = true))
        assertEquals("invalid_url", ReleaseSource.refusalOfBundle("https://evil.example/a.zip", "0.6.0", hash, false))
        assertEquals("invalid_hash", ReleaseSource.refusalOfBundle(url, "0.6.0", "", hasFileList = false))
    }

    @Test
    fun `a hash is 64 hexadecimal digits in lower case`() {
        assertTrue(ReleaseSource.isSha256("a1".repeat(32)))
        for (hash in listOf("", "a1".repeat(31), "a1".repeat(33), "A1".repeat(32), "g1".repeat(32), "a1".repeat(32) + "\n")) {
            assertFalse(hash, ReleaseSource.isSha256(hash))
        }
    }

    @Test
    fun `redirects stay inside GitHub`() {
        assertTrue(ReleaseSource.canFollow(ReleaseSource.MANIFEST_URL))
        assertTrue(ReleaseSource.canFollow("https://release-assets.githubusercontent.com/x?sig=a%2Fb"))
        assertTrue(ReleaseSource.canFollow("https://objects.githubusercontent.com/x"))
        val refused = listOf(
            "http://github.com/x",
            "https://evil.example/x",
            "https://raw.githubusercontent.com/evil/x",
            "https://github.com.evil.example/x",
            "https://github.com@evil.example/x",
            "https://user@github.com/x",
            "https://github.com:8443/x",
            "/relative",
            "not a url",
            "",
        )
        for (url in refused) assertFalse(url, ReleaseSource.canFollow(url))
    }
}
