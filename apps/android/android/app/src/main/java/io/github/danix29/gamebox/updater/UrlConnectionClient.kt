package io.github.danix29.gamebox.updater

import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

private const val TIMEOUT_MS = 20_000

/** Redirects are not followed here, so that ReleaseDownloader can check each address first. */
object UrlConnectionClient : HttpClient {
    override fun get(url: String): HttpResponse {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.instanceFollowRedirects = false
        connection.connectTimeout = TIMEOUT_MS
        connection.readTimeout = TIMEOUT_MS
        connection.useCaches = false
        // Compressed answers have no known length, and an APK gains nothing from it.
        connection.setRequestProperty("Accept-Encoding", "identity")
        return object : HttpResponse {
            override val status = connection.responseCode
            override val location: String? = connection.getHeaderField("Location")
            override val length = connection.contentLengthLong
            override val body: InputStream get() = connection.inputStream
            override fun close() = connection.disconnect()
        }
    }
}
