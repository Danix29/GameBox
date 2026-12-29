package io.github.danix29.gamebox.updater

import java.security.MessageDigest
import java.util.Base64
import org.bouncycastle.crypto.params.MLDSAParameters
import org.bouncycastle.crypto.params.MLDSAPublicKeyParameters
import org.bouncycastle.crypto.params.ParametersWithContext
import org.bouncycastle.crypto.signers.MLDSASigner

/**
 * Post-quantum signature of the releases: FIPS 204, ML-DSA-65, over `ota-manifest.json`.
 * The same rules as packages/core/src/ota-signature.ts and ota_signature.rs. The three answer to
 * fixtures/pqc-ota-vectors.json.
 */
object OtaSignature {
    enum class Verdict { VALID, MALFORMED, UNKNOWN_SCHEMA, UNKNOWN_KEY, BAD_SIGNATURE }

    /** FIPS 204 mixes it into what is signed: a signature made for something else is worth nothing here. */
    internal val CONTEXT = "gamebox-ota-v1".toByteArray()
    private const val PUBLIC_KEY_BYTES = 1952

    // Digits are spelled out because on Android \d also matches other alphabets.
    private val HEADER = Regex("^gamebox-ota-signature-v([0-9]{1,4})\n")
    private val FILE = Regex(
        "gamebox-ota-signature-v1\n" +
            "((?:0|[1-9][0-9]{0,3})\\.(?:0|[1-9][0-9]?)\\.(?:0|[1-9][0-9]?))\n" +
            "((?:[0-9a-f]{16} [A-Za-z0-9+/]{4412}\n){1,4})",
    )

    /** One good signature of a key we trust is enough, so that a release can carry the old key and the new one. */
    fun check(manifest: ByteArray, signatureFile: String, publicKeys: List<String>): Verdict {
        val schema = HEADER.find(signatureFile)?.groupValues?.get(1)
        if (schema != null && schema != "1") return Verdict.UNKNOWN_SCHEMA
        val (version, lines) = FILE.matchEntire(signatureFile)?.destructured ?: return Verdict.MALFORMED

        val keys = publicKeys.map(Base64.getDecoder()::decode).associateBy(::keyIdOf)
        val payload = signedPayload(version, manifest)
        var verdict = Verdict.UNKNOWN_KEY
        for (line in lines.trimEnd('\n').split('\n')) {
            val key = keys[line.substringBefore(' ')] ?: continue
            if (isSigned(payload, Base64.getDecoder().decode(line.substringAfter(' ')), key)) return Verdict.VALID
            verdict = Verdict.BAD_SIGNATURE
        }
        return verdict
    }

    internal fun signedPayload(version: String, manifest: ByteArray): ByteArray = listOf(
        "v1",
        version,
        hex(sha256(manifest)),
        "https://github.com/Danix29/GameBox/releases/download/v$version/ota-manifest.json",
    ).joinToString("\n").toByteArray()

    internal fun keyIdOf(publicKey: ByteArray) = hex(sha256(publicKey).copyOf(8))

    private fun isSigned(payload: ByteArray, signature: ByteArray, publicKey: ByteArray): Boolean {
        if (publicKey.size != PUBLIC_KEY_BYTES) return false
        val key = MLDSAPublicKeyParameters(MLDSAParameters.ml_dsa_65, publicKey)
        // Used directly, without registering a provider, so that the APK only carries this algorithm.
        val signer = MLDSASigner()
        signer.init(false, ParametersWithContext(key, CONTEXT))
        signer.update(payload, 0, payload.size)
        return signer.verifySignature(signature)
    }

    private fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
}
