package io.github.danix29.gamebox.updater

import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

private const val APK = "https://github.com/Danix29/GameBox/releases/download/v0.6.0/GameBox-0.6.0.apk"
private const val ASSET = "https://release-assets.githubusercontent.com/apk"
private const val MB = 1024L * 1024

private class Answer(
    override val status: Int,
    content: ByteArray = ByteArray(0),
    override val location: String? = null,
    override val length: Long = content.size.toLong(),
    override val body: InputStream = ByteArrayInputStream(content),
) : HttpResponse {
    var isClosed = false
    override fun close() {
        isClosed = true
    }
}

class ReleaseDownloaderTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val content = ByteArray(300_000) { (it % 251).toByte() }
    private val hash = MessageDigest.getInstance("SHA-256").digest(content).joinToString("") { "%02x".format(it) }
    private val visited = mutableListOf<String>()
    private lateinit var target: File

    @Before
    fun setUp() {
        target = File(folder.root, "GameBox.apk")
    }

    private fun server(vararg answers: Pair<String, Answer>) = ReleaseDownloader { url ->
        visited += url
        answers.toMap().getValue(url)
    }

    private fun ReleaseDownloader.save(sha256: String = hash, maxBytes: Long = MB, onProgress: (Int) -> Unit = {}) =
        saveVerified(APK, sha256, target, maxBytes, onProgress)

    private fun assertFails(code: String, task: () -> Unit) {
        assertEquals(code, assertThrows(UpdateException::class.java, task).code)
        assertEquals("Something was left behind", emptyList<File>(), folder.root.listFiles().orEmpty().toList())
    }

    @Test
    fun `saves a file whose hash matches, following the redirect of GitHub`() {
        val progress = mutableListOf<Int>()
        server(APK to Answer(302, location = ASSET), ASSET to Answer(200, content)).save { progress += it }
        assertArrayEquals(content, target.readBytes())
        assertEquals(listOf(APK, ASSET), visited)
        assertEquals(100, progress.last())
        assertEquals(progress.sorted(), progress)
        assertEquals(listOf(target), folder.root.listFiles().orEmpty().toList())
    }

    @Test
    fun `deletes a file with another hash`() {
        assertFails("hash_mismatch") { server(APK to Answer(200, content)).save(sha256 = "0".repeat(64)) }
    }

    @Test
    fun `deletes a file cut short`() {
        assertFails("hash_mismatch") { server(APK to Answer(200, content.copyOf(1000))).save() }
    }

    @Test
    fun `never leaves GitHub`() {
        for (evil in listOf("https://evil.example/a.apk", "http://github.com/a.apk", "file:///data/a.apk")) {
            visited.clear()
            assertFails("invalid_url") { server(APK to Answer(302, location = evil)).save() }
            assertEquals(listOf(APK), visited)
        }
    }

    @Test
    fun `gives up on endless or empty redirects`() {
        assertFails("download_failed") { server(APK to Answer(302, location = APK)).save() }
        assertEquals(5, visited.size)
        assertFails("download_failed") { server(APK to Answer(302)).save() }
    }

    @Test
    fun `stops at the size limit, whatever the server announces`() {
        assertFails("too_large") { server(APK to Answer(200, content)).save(maxBytes = 1000) }
        assertFails("too_large") { server(APK to Answer(200, content, length = 10)).save(maxBytes = 1000) }
        assertFails("too_large") { server(APK to Answer(200, content, length = -1)).save(maxBytes = 1000) }
    }

    @Test
    fun `works without knowing the size`() {
        server(APK to Answer(200, content, length = -1)).save { throw AssertionError("There is no percentage to show") }
        assertTrue(target.exists())
    }

    @Test
    fun `tells a missing release from a broken server and from no connection`() {
        assertFails("not_published") { server(APK to Answer(404)).save() }
        assertFails("download_failed") { server(APK to Answer(500)).save() }
        assertFails("offline") { ReleaseDownloader { throw IOException("no route") }.save() }
        val broken = object : InputStream() {
            override fun read() = throw IOException("connection reset")
        }
        assertFails("offline") { server(APK to Answer(200, length = 9, body = broken)).save() }
    }

    @Test
    fun `replaces an older file and closes every connection`() {
        target.writeText("old")
        val answers = listOf(Answer(302, location = ASSET), Answer(200, content))
        server(APK to answers[0], ASSET to answers[1]).save()
        assertArrayEquals(content, target.readBytes())
        assertTrue(answers.all { it.isClosed })
    }

    @Test
    fun `reads short texts and refuses long ones`() {
        val url = ReleaseSource.MANIFEST_URL
        val text = "{\"é\":1}".toByteArray()
        assertArrayEquals(text, server(url to Answer(200, text)).readBytes(url, 100))
        assertFails("too_large") { server(url to Answer(200, content)).readBytes(url, 100) }
        assertFalse(target.exists())
    }
}
