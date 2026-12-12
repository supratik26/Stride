package app.stride.tracker

import android.os.Bundle
import androidx.activity.EdgeToEdge
import androidx.core.view.WindowCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(StridePlugin::class.java)
        super.onCreate(savedInstanceState)
        EdgeToEdge.enable(this)
        window.decorView.setBackgroundColor(0xFF000000.toInt())
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = false
        controller.isAppearanceLightNavigationBars = false
    }
}
