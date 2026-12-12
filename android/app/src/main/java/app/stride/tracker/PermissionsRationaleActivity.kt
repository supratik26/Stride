package app.stride.tracker

import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class PermissionsRationaleActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.BLACK)
            val pad = (24 * resources.displayMetrics.density).toInt()
            setPadding(pad, pad, pad, pad)
        }

        val title = TextView(this).apply {
            text = "Stride Privacy & Step Data"
            textSize = 22f
            setTextColor(0xFFF4F1EA.toInt())
        }

        val body = TextView(this).apply {
            text = "Stride reads your step counts locally on-device from the hardware step counter and optionally Health Connect to render your daily progress, analytics, and 30-day records. Zero health data is uploaded or shared."
            textSize = 15f
            setTextColor(0xFF9E9A92.toInt())
            val top = (14 * resources.displayMetrics.density).toInt()
            setPadding(0, top, 0, top * 2)
        }

        val close = Button(this).apply {
            text = "Close"
            setTextColor(0xFF0B0A09.toInt())
            setBackgroundColor(0xFFE07A5F.toInt())
            setOnClickListener { finish() }
        }

        root.addView(title)
        root.addView(body)
        root.addView(
            close,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        )
        setContentView(root)
    }
}
