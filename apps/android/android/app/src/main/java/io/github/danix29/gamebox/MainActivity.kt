package io.github.danix29.gamebox

import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type
import com.getcapacitor.BridgeActivity
import io.github.danix29.gamebox.scanner.AppScannerPlugin
import io.github.danix29.gamebox.updater.AppUpdaterPlugin

/** First WebView that tells the page about the system bars with env(safe-area-inset-*). */
private const val WEBVIEW_WITH_INSETS = 140

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        registerPlugin(AppScannerPlugin::class.java)
        registerPlugin(AppUpdaterPlugin::class.java)
        registerPlugin(SystemBarsPlugin::class.java)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        useFastestRefreshRate()
        // Without a WebView there is no bridge, only Capacitor's own explanation.
        bridge?.let { placeContent(it.webView.parent as View) }
    }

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
