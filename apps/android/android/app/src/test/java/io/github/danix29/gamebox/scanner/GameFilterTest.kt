package io.github.danix29.gamebox.scanner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

private const val OWN = "io.github.danix29.gamebox"

class GameFilterTest {
    private val game = InstalledApp("com.supercell.brawlstars", "60.1", isSystem = false, isGame = true)
    private val chat = InstalledApp("com.example.chat", "2.0", isSystem = false, isGame = false)
    private val library = InstalledApp("com.example.library", null, isSystem = false, isGame = false)
    private val clock = InstalledApp("com.android.clock", "14", isSystem = true, isGame = false)
    private val bundledGame = InstalledApp("com.vendor.chess", "1", isSystem = true, isGame = true)
    private val self = InstalledApp(OWN, "0.5.0", isSystem = false, isGame = true)
    private val everything = listOf(game, chat, library, clock, bundledGame, self)

    private val asked = mutableListOf<String>()
    private val labels = mapOf(
        game.packageName to " Brawl Stars ",
        chat.packageName to "ámbar chat",
        bundledGame.packageName to "Ajedrez",
        library.packageName to "",
    )
    private val filter = GameFilter(OWN, object : AppDetails {
        override fun labelOf(packageName: String) = labels.getValue(packageName).also { asked += packageName }
        override fun canBeOpened(packageName: String) = packageName != library.packageName
    })

    private fun select(apps: List<InstalledApp>, includeUserApps: Boolean = false) = filter.select(apps, includeUserApps)

    @Test
    fun `by default only declared games are returned, also the ones that came with the phone`() {
        assertEquals(
            listOf(bundledGame.packageName, game.packageName),
            select(everything).map { it.packageName },
        )
    }

    @Test
    fun `other apps are added on request, never the ones of the system nor those without a screen`() {
        val found = select(everything, includeUserApps = true)
        assertEquals(
            setOf(bundledGame.packageName, game.packageName, chat.packageName),
            found.map { it.packageName }.toSet(),
        )
    }

    @Test
    fun `GameBox never lists itself`() {
        assertTrue(select(listOf(self), includeUserApps = true).isEmpty())
    }

    @Test
    fun `confidence tells declared games from the rest`() {
        val confidence = select(listOf(game, chat), includeUserApps = true).associate { it.packageName to it.confidence.id }
        assertEquals(mapOf(game.packageName to "high", chat.packageName to "medium"), confidence)
    }

    @Test
    fun `only the four agreed fields come out, without blanks`() {
        assertEquals(
            listOf(ScannedApp("com.supercell.brawlstars", "Brawl Stars", "60.1", Confidence.HIGH)),
            select(listOf(game)),
        )
    }

    @Test
    fun `an app without name or version is still listed`() {
        val nameless = library.copy(isGame = true)
        assertEquals(
            listOf(ScannedApp(nameless.packageName, nameless.packageName, "", Confidence.HIGH)),
            select(listOf(nameless)),
        )
    }

    @Test
    fun `nothing is asked about the apps that are left out`() {
        select(everything)
        assertEquals(setOf(game.packageName, bundledGame.packageName), asked.toSet())
    }

    @Test
    fun `an empty phone gives an empty list`() {
        assertTrue(select(emptyList(), includeUserApps = true).isEmpty())
    }
}
