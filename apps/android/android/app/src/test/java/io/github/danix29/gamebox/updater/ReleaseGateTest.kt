package io.github.danix29.gamebox.updater

import java.io.ByteArrayInputStream
import java.io.InputStream
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ReleaseGateTest {
    private val good = OtaVectors.cases.first()
    private val gate = ReleaseGate(good.trustedKeys)
    private val release = JSONObject(good.manifest)

    private fun server(manifest: String? = good.manifest, signature: String? = good.signature) = ReleaseDownloader { url ->
        val text = if (url == ReleaseSource.SIGNATURE_URL) signature else manifest
        object : HttpResponse {
            override val status = if (text == null) 404 else 200
            override val location: String? = null
            override val length = -1L
            override val body: InputStream = ByteArrayInputStream(text.orEmpty().toByteArray())
            override fun close() = Unit
        }
    }

    private fun allows(file: String) = release.getJSONObject(file).let { gate.allows(it.getString("url"), it.getString("sha256")) }

    private fun assertRefused(code: String, downloader: ReleaseDownloader) {
        assertEquals(code, assertThrows(UpdateException::class.java) { gate.open(downloader) }.code)
        assertFalse(allows("web") || allows("android"))
    }

    @Test
    fun `allows nothing before reading a signed release`() {
        assertFalse(allows("web") || allows("android"))
        assertFalse(gate.allows("", ""))
    }

    @Test
    fun `allows exactly the files of the signed manifest`() {
        val opened = gate.open(server())
        assertEquals(good.manifest, opened.manifest)
        assertEquals(good.signature, opened.signature)
        assertTrue(allows("web") && allows("android"))

        val web = release.getJSONObject("web")
        val android = release.getJSONObject("android")
        assertFalse(gate.allows(android.getString("url"), "0".repeat(64)))
        assertFalse(gate.allows(android.getString("url"), web.getString("sha256")))
        assertFalse(gate.allows(android.getString("url").replace("1.2.0", "1.1.0"), android.getString("sha256")))
    }

    @Test
    fun `a bad release also closes what was open`() {
        for (case in OtaVectors.cases.filter { it.trustedKeys == good.trustedKeys && it.expected != "valid" }) {
            gate.open(server())
            assertRefused("bad_signature", server(case.manifest, case.signature))
        }
    }

    @Test
    fun `a release without signature is not the same as no release`() {
        assertRefused("bad_signature", server(signature = null))
        assertRefused("not_published", server(manifest = null))
    }

    @Test
    fun `needs a release inside the signed text`() {
        val gate = ReleaseGate(emptyList()) { _, _, _ -> OtaSignature.Verdict.VALID }
        for (text in listOf("", "[]", "{\"web\":{}}")) {
            assertEquals("download_failed", assertThrows(UpdateException::class.java) { gate.open(server(manifest = text)) }.code)
        }
        // A release may bring no APK.
        gate.open(server(manifest = "{\"web\":{\"url\":\"a\",\"sha256\":\"B\"},\"android\":null}"))
        assertTrue(gate.allows("a", "b"))
    }
}
