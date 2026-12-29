package io.github.danix29.gamebox.updater

import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * fixtures/pqc-ota-vectors.json, the file that TypeScript and Rust also answer to.
 * It compiles with the org.json of Android, which has less than the one that runs here.
 */
internal object OtaVectors {
    class Case(val name: String, val expected: String, val trustedKeys: List<String>, val manifest: String, val signature: String)

    private val json = JSONObject(File(System.getProperty("otaVectors")!!).readText())
    val context: String = json.getString("context")
    val keys: JSONObject = json.getJSONObject("keys")
    val keyNames = keys.keys().asSequence().toList()
    val signing: JSONObject = json.getJSONObject("signing")
    val cases = json.getJSONArray("cases").mapAll(JSONArray::getJSONObject).map {
        Case(
            it.getString("name"),
            it.getString("expected"),
            it.getJSONArray("trustedKeys").mapAll(JSONArray::getString).map(::publicKey),
            it.getString("manifest"),
            it.getString("signature"),
        )
    }

    fun publicKey(name: String): String = keys.getJSONObject(name).getString("publicKey")

    private fun <T> JSONArray.mapAll(read: JSONArray.(Int) -> T) = (0 until length()).map { read(it) }
}
