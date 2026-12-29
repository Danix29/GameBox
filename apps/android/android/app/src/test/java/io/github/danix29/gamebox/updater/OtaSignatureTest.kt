package io.github.danix29.gamebox.updater

import io.github.danix29.gamebox.BuildConfig
import java.util.Base64
import org.bouncycastle.crypto.params.MLDSAParameters
import org.bouncycastle.crypto.params.MLDSAPrivateKeyParameters
import org.bouncycastle.crypto.params.ParametersWithContext
import org.bouncycastle.crypto.signers.MLDSASigner
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private fun decode(text: String) = Base64.getDecoder().decode(text)
private fun encode(bytes: ByteArray) = Base64.getEncoder().encodeToString(bytes)

class OtaSignatureTest {
    private fun privateKey(name: String) =
        MLDSAPrivateKeyParameters(MLDSAParameters.ml_dsa_65, decode(OtaVectors.keys.getJSONObject(name).getString("seed")))

    @Test
    fun `gives the verdict of every shared vector`() {
        assertArrayEquals(OtaVectors.context.toByteArray(), OtaSignature.CONTEXT)
        assertTrue("only ${OtaVectors.cases.size} cases", OtaVectors.cases.size >= 30)
        for (case in OtaVectors.cases) {
            val verdict = OtaSignature.check(case.manifest.toByteArray(), case.signature, case.trustedKeys)
            assertEquals(case.name, case.expected, verdict.name.lowercase())
        }
    }

    @Test
    fun `signs the same bytes with the same seed`() {
        val signing = OtaVectors.signing
        val payload = OtaSignature.signedPayload(signing.getString("version"), signing.getString("manifest").toByteArray())
        assertEquals(signing.getString("payload"), encode(payload))
        // Without a source of randomness it signs in the deterministic way of FIPS 204.
        val signer = MLDSASigner()
        signer.init(true, ParametersWithContext(privateKey(signing.getString("key")), OtaSignature.CONTEXT))
        signer.update(payload, 0, payload.size)
        assertEquals(signing.getString("signature"), encode(signer.generateSignature()))
    }

    @Test
    fun `gets the same public key from the same seed`() {
        for (name in OtaVectors.keyNames) {
            val publicKey = privateKey(name).publicKey
            assertEquals(OtaVectors.publicKey(name), encode(publicKey))
            assertEquals(OtaVectors.keys.getJSONObject(name).getString("id"), OtaSignature.keyIdOf(publicKey))
        }
    }

    @Test
    fun `brings real keys and none of the tests`() {
        val trusted = BuildConfig.OTA_PUBLIC_KEYS.toList()
        for (key in trusted) assertEquals(1952, decode(key).size)
        for (name in OtaVectors.keyNames) assertFalse(name, OtaVectors.publicKey(name) in trusted)
    }

    @Test
    fun `a key of another size opens nothing`() {
        val short = ByteArray(100)
        val signature = OtaVectors.cases.first().signature
        val claimed = signature.replace(signature.lines()[2].substringBefore(' '), OtaSignature.keyIdOf(short))
        val verdict = OtaSignature.check(OtaVectors.cases.first().manifest.toByteArray(), claimed, listOf(encode(short)))
        assertEquals(OtaSignature.Verdict.BAD_SIGNATURE, verdict)
    }
}
