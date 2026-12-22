package io.github.danix29.gamebox.updater

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

/** [code] is what the page receives and translates. */
class UpdateException(val code: String, cause: Throwable? = null) : Exception(code, cause)

interface HttpResponse : Closeable {
    val status: Int
    val location: String?
    /** Bytes announced by the server, or -1. */
    val length: Long
    val body: InputStream
}

/** One request without following redirects. */
fun interface HttpClient {
    @Throws(IOException::class)
    fun get(url: String): HttpResponse
}

class ReleaseDownloader(private val http: HttpClient) {
    fun readText(url: String, maxBytes: Long): String {
        val text = ByteArrayOutputStream()
        download(url, maxBytes) { response -> copy(response, text, maxBytes) }
        return text.toString(Charsets.UTF_8.name())
    }

    /**
     * Leaves in [target] a file with exactly the expected [sha256], or nothing at all. The file
     * has another name until its hash is known, so nobody can open it half checked.
     */
    fun saveVerified(url: String, sha256: String, target: File, maxBytes: Long, onProgress: (Int) -> Unit) {
        val partial = File(target.path + ".part")
        val digest = MessageDigest.getInstance("SHA-256")
        try {
            download(url, maxBytes) { response ->
                partial.outputStream().use { file ->
                    copy(response, file, maxBytes) { bytes, count, total ->
                        digest.update(bytes, 0, count)
                        if (response.length > 0) onProgress((total * 100 / response.length).toInt().coerceAtMost(100))
                    }
                }
            }
            val actual = digest.digest().joinToString("") { "%02x".format(it) }
            if (actual != sha256) throw UpdateException("hash_mismatch")
            if (!partial.renameTo(target)) throw UpdateException("storage_failed")
        } finally {
            partial.delete()
        }
    }

    private fun download(url: String, maxBytes: Long, read: (HttpResponse) -> Unit) {
        try {
            open(url).use { response ->
                if (response.length > maxBytes) throw UpdateException("too_large")
                read(response)
            }
        } catch (error: IOException) {
            throw UpdateException("offline", error)
        }
    }

    private fun open(address: String): HttpResponse {
        var url = address
        repeat(MAX_REDIRECTS + 1) {
            if (!ReleaseSource.canFollow(url)) throw UpdateException("invalid_url")
            val response = http.get(url)
            when (response.status) {
                200 -> return response
                301, 302, 303, 307, 308 -> {
                    url = response.use { it.location } ?: throw UpdateException("download_failed")
                }
                404 -> response.use { throw UpdateException("not_published") }
                else -> response.use { throw UpdateException("download_failed") }
            }
        }
        throw UpdateException("download_failed")
    }

    /** Counts what really arrives: the length that a server announces proves nothing. */
    private fun copy(
        response: HttpResponse,
        output: OutputStream,
        maxBytes: Long,
        onChunk: (bytes: ByteArray, count: Int, total: Long) -> Unit = { _, _, _ -> },
    ) {
        val buffer = ByteArray(BUFFER_BYTES)
        var total = 0L
        while (true) {
            val count = response.body.read(buffer)
            if (count < 0) return
            total += count
            if (total > maxBytes) throw UpdateException("too_large")
            output.write(buffer, 0, count)
            onChunk(buffer, count, total)
        }
    }

    private companion object {
        const val MAX_REDIRECTS = 4
        const val BUFFER_BYTES = 64 * 1024
    }
}
