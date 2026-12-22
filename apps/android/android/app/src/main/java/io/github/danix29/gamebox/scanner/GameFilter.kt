package io.github.danix29.gamebox.scanner

/** What Android knows about an app without loading anything from it. */
data class InstalledApp(
    val packageName: String,
    val versionName: String?,
    val isSystem: Boolean,
    val isGame: Boolean,
)

enum class Confidence(val id: String) { HIGH("high"), MEDIUM("medium") }

/** Everything that leaves the plugin. */
data class ScannedApp(
    val packageName: String,
    val label: String,
    val versionName: String,
    val confidence: Confidence,
)

/** Slow questions, asked only about the apps that stay in the list. */
interface AppDetails {
    fun labelOf(packageName: String): String
    fun canBeOpened(packageName: String): Boolean
}

class GameFilter(private val ownPackage: String, private val details: AppDetails) {
    /**
     * Games as their developers declare them. With [includeUserApps], also the rest of the apps
     * that the person installed and can open, because many games do not declare it.
     */
    fun select(apps: List<InstalledApp>, includeUserApps: Boolean): List<ScannedApp> =
        apps.asSequence()
            .filter { it.packageName != ownPackage }
            .filter { it.isGame || (includeUserApps && !it.isSystem && details.canBeOpened(it.packageName)) }
            .map(::toScannedApp)
            .sortedBy { it.label.lowercase() }
            .toList()

    private fun toScannedApp(app: InstalledApp) = ScannedApp(
        packageName = app.packageName,
        label = details.labelOf(app.packageName).trim().ifEmpty { app.packageName },
        versionName = app.versionName.orEmpty(),
        confidence = if (app.isGame) Confidence.HIGH else Confidence.MEDIUM,
    )
}
