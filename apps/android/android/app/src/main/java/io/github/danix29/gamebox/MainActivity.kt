package io.github.danix29.gamebox

import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.Logger
import com.getcapacitor.PluginManager
import io.github.danix29.gamebox.scanner.AppScannerPlugin
import io.github.danix29.gamebox.updater.AppUpdaterPlugin
import kotlin.concurrent.thread

/** First WebView that tells the page about the system bars with env(safe-area-inset-*). */
private const val WEBVIEW_WITH_INSETS = 140

/** True when the page had something open and has closed it. See lib/native/back.ts. */
private const val CLOSE_IN_PAGE = "!window.dispatchEvent(new Event('gamebox:back', { cancelable: true }))"

class MainActivity : BridgeActivity() {
    private var instanceState: Bundle? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        instanceState = savedInstanceState
        super.onCreate(savedInstanceState)
        // Until the page says which theme it has.
        val bars = if (isNight()) {
            SystemBarStyle.dark(Color.TRANSPARENT)
        } else {
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        }
        enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
        useFastestRefreshRate()
        goBackInsidePage()
        if (savedInstanceState == null) deleteCameraPhotos()
        // Without a WebView there is no bridge, only Capacitor's own explanation.
        bridge?.let { placeContent(it.webView.parent as View) }
    }

    /**
     * Same steps as in BridgeActivity, with our own list of plugins: it is the only way to put
     * GuardedUpdaterPlugin in the place of the library's one, instead of having both.
     */
    override fun load() {
        val plugins = pluginsOf(PluginManager(assets)::loadPluginClasses) { error ->
            Logger.error("The list of plugins cannot be read; opening with the updater only", error)
        }
        bridge = Bridge.Builder(this)
            .setInstanceState(instanceState)
            .addPlugins(plugins)
            .addPlugin(AppScannerPlugin::class.java)
            .addPlugin(AppUpdaterPlugin::class.java)
            .addPlugin(SystemBarsPlugin::class.java)
            .create()
        // A WebView is white until the page paints, which would flash after a black splash screen.
        bridge.webView?.setBackgroundColor(getColor(R.color.ground))
        keepRunning = bridge.shouldKeepRunning()
        onNewIntent(intent)
    }

    /** The camera leaves here the photos of shelves. Once read, nobody needs them. */
    private fun deleteCameraPhotos() {
        val folder = getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: return
        thread { folder.listFiles()?.forEach { it.delete() } }
    }

    /** Left alone, Android would close the app from any screen. */
    private fun goBackInsidePage() {
        onBackPressedDispatcher.addCallback(this) {
            val page = bridge?.webView ?: return@addCallback finish()
            page.evaluateJavascript(CLOSE_IN_PAGE) { isClosed ->
                when {
                    isClosed == "true" -> Unit
                    page.canGoBack() -> page.goBack()
                    else -> moveTaskToBack(true)
                }
            }
        }
    }

    private fun isNight(): Boolean =
        resources.configuration.uiMode.and(Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    /** Phones with 120 Hz screens may start apps at 60 until they ask for more. */
    private fun useFastestRefreshRate() {
        @Suppress("DEPRECATION")
        val screen = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) display else windowManager.defaultDisplay) ?: return
        val current = screen.mode
        val fastest = screen.supportedModes
            .filter { it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight }
            .maxByOrNull { it.refreshRate } ?: return
        window.attributes = window.attributes.apply { preferredDisplayModeId = fastest.modeId }
    }

    /** The page draws under the system bars, but never under the keyboard. */
    private fun placeContent(container: View) {
        val pageKnowsInsets = webViewVersion() >= WEBVIEW_WITH_INSETS
        ViewCompat.setOnApplyWindowInsetsListener(container) { view, insets ->
            val bars = insets.getInsets(Type.systemBars() or Type.displayCutout())
            val keyboard = insets.getInsets(Type.ime()).bottom
            if (!pageKnowsInsets) {
                view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard))
                return@setOnApplyWindowInsetsListener WindowInsetsCompat.CONSUMED
            }
            view.setPadding(0, 0, 0, keyboard)
            if (keyboard == 0) return@setOnApplyWindowInsetsListener insets
            // The keyboard covers the navigation bar, so the page must not leave room for it too.
            WindowInsetsCompat.Builder(insets)
                .setInsets(Type.systemBars(), Insets.of(bars.left, bars.top, bars.right, 0))
                .setInsets(Type.ime(), Insets.NONE)
                .build()
        }
    }

    private fun webViewVersion(): Int =
        WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0
}
