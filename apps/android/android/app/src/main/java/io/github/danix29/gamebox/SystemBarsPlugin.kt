package io.github.danix29.gamebox

import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import androidx.core.view.WindowCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

private val COLOR = Regex("#[0-9a-fA-F]{6}")

/** The theme belongs to the page, so the page says what goes behind it: pure black on OLED. */
@CapacitorPlugin(name = "SystemBars")
class SystemBarsPlugin : Plugin() {
    @PluginMethod
    fun setTheme(call: PluginCall) {
        val background = call.getString("background").orEmpty()
        val isDark = call.getBoolean("isDark", false) ?: false
        if (!COLOR.matches(background)) {
            call.reject("invalid_color", "invalid_color")
            return
        }
        activity.runOnUiThread {
            val window = activity.window
            window.setBackgroundDrawable(ColorDrawable(Color.parseColor(background)))
            WindowCompat.getInsetsController(window, window.decorView).run {
                isAppearanceLightStatusBars = !isDark
                isAppearanceLightNavigationBars = !isDark
            }
            call.resolve()
        }
    }
}
