package io.github.danix29.gamebox.updater

import org.json.JSONException
import org.json.JSONObject

private const val TEXT_MAX_BYTES = 64L * 1024

/** Both files as they were published. */
class SignedManifest(val manifest: String, val signature: String)

/**
 * The page asks for a file, but the signed manifest decides: only the addresses and hashes written
 * in the last manifest whose signature was good can be downloaded.
 */
class ReleaseGate(
    private val publicKeys: List<String>,
    private val verify: (ByteArray, String, List<String>) -> OtaSignature.Verdict = OtaSignature::check,
) {
    /** The SHA-256 of each address. */
    @Volatile
    private var approved = emptyMap<String, String>()

    /** Reads the last release. If its signature is not good, whatever was allowed before stops being so. */
    fun open(downloader: ReleaseDownloader): SignedManifest {
        approved = emptyMap()
        val manifest = downloader.readBytes(ReleaseSource.MANIFEST_URL, TEXT_MAX_BYTES)
        val signature = try {
            downloader.readBytes(ReleaseSource.SIGNATURE_URL, TEXT_MAX_BYTES).toString(Charsets.UTF_8)
        } catch (error: UpdateException) {
            // There is a release, but nobody signed it.
            throw if (error.code == "not_published") UpdateException("bad_signature", error) else error
        }
        if (verify(manifest, signature, publicKeys) != OtaSignature.Verdict.VALID) throw UpdateException("bad_signature")
        val text = manifest.toString(Charsets.UTF_8)
        approved = filesOf(text)
        return SignedManifest(text, signature)
    }

    fun allows(url: String, sha256: String) = sha256.isNotEmpty() && approved[url] == sha256

    private fun filesOf(manifest: String): Map<String, String> = try {
        val release = JSONObject(manifest)
        listOfNotNull(release.optJSONObject("web"), release.optJSONObject("android"))
            .associate { it.getString("url") to it.getString("sha256").lowercase() }
    } catch (error: JSONException) {
        throw UpdateException("download_failed", error)
    }
}
