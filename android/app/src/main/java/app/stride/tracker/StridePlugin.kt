package app.stride.tracker

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.HapticFeedbackConstants
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.health.connect.client.PermissionController
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

@CapacitorPlugin(name = "StrideNative")
class StridePlugin : Plugin(), SensorEventListener {

    private lateinit var db: StrideDatabaseHelper
    private lateinit var sensorManager: SensorManager
    private var stepSensor: Sensor? = null
    private var foregroundListenerRegistered = false

    @Volatile
    private var hcGrantedCached = false

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private lateinit var runtimePermLauncher: ActivityResultLauncher<Array<String>>
    private lateinit var batteryLauncher: ActivityResultLauncher<Intent>
    private lateinit var healthConnectLauncher: ActivityResultLauncher<Set<String>>

    private var pendingPermCall: PluginCall? = null
    private var pendingHcCall: PluginCall? = null

    private val stepReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            pushSnapshotToWeb()
        }
    }

    override fun load() {
        db = StrideDatabaseHelper.getInstance(context)
        sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        stepSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)

        runtimePermLauncher = bridge.registerForActivityResult(
            ActivityResultContracts.RequestMultiplePermissions()
        ) {
            promptBatteryOptimizationAndResolve()
        }

        batteryLauncher = bridge.registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) {
            finishPermissionFlow()
        }

        healthConnectLauncher = bridge.registerForActivityResult(
            PermissionController.createRequestPermissionResultContract()
        ) { granted ->
            val call = pendingHcCall
            pendingHcCall = null
            if (granted.containsAll(HealthConnectHelper.REQUIRED_PERMISSIONS)) {
                hcGrantedCached = true
                scope.launch {
                    val days = HealthConnectHelper.readLast30Days(context)
                    db.importHealthConnectDays(days)
                    val snap = buildSnapshot()
                    pushSnapshotToWeb(snap)
                    call?.resolve(snap)
                }
            } else {
                hcGrantedCached = false
                call?.resolve(buildSnapshot())
            }
        }

        ContextCompat.registerReceiver(
            context,
            stepReceiver,
            IntentFilter(StepCounterService.ACTION_STEP_BROADCAST),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        refreshHealthConnectStatusAsync()

        if (db.isWalking() && hasActivityPermission()) {
            StepCounterService.startWalkService(context, uiActive = true)
        }
    }

    override fun handleOnResume() {
        super.handleOnResume()
        refreshHealthConnectStatusAsync()
        if (db.isWalking()) {
            if (StepCounterService.isRunning) {
                StepCounterService.setUiMode(context, uiActive = true)
            } else if (hasActivityPermission()) {
                StepCounterService.startWalkService(context, uiActive = true)
            }
        } else {
            registerForegroundListenerIfNeeded()
        }
        pushSnapshotToWeb()
    }

    override fun handleOnPause() {
        unregisterForegroundListener()
        if (StepCounterService.isRunning) {
            StepCounterService.setUiMode(context, uiActive = false)
        }
        super.handleOnPause()
    }

    override fun handleOnDestroy() {
        unregisterForegroundListener()
        try {
            context.unregisterReceiver(stepReceiver)
        } catch (_: Throwable) {
        }
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getSnapshot(call: PluginCall) {
        if (StepCounterService.isRunning) {
            StepCounterService.flushService(context)
        } else if (foregroundListenerRegistered) {
            sensorManager.flush(this)
        }
        val snap = buildSnapshot()
        val theme = snap.getJSObject("settings")?.getString("theme")
        if (theme != null) {
            applySystemBarsTheme(theme == "light")
        }
        call.resolve(snap)
    }

    @PluginMethod
    fun updateSettings(call: PluginCall) {
        val dailyGoal = if (call.hasOption("dailyGoal")) call.getInt("dailyGoal") else null
        val strideCm = if (call.hasOption("strideCm")) call.getInt("strideCm") else null
        val theme = if (call.hasOption("theme")) call.getString("theme") else null
        val devQuickAdd = if (call.hasOption("devQuickAdd")) call.getBoolean("devQuickAdd") else null

        db.updateSettings(dailyGoal, strideCm, theme, devQuickAdd)
        if (theme != null) {
            applySystemBarsTheme(theme == "light")
        }
        call.resolve(buildSnapshot())
    }

    @PluginMethod
    fun toggleWalk(call: PluginCall) {
        val walking = db.toggleLiveWalk()
        if (walking) {
            unregisterForegroundListener()
            if (hasActivityPermission()) {
                StepCounterService.startWalkService(context, uiActive = true)
            }
        } else {
            StepCounterService.pauseWalkService(context)
            registerForegroundListenerIfNeeded()
        }
        call.resolve(buildSnapshot())
    }

    @PluginMethod
    fun addSteps(call: PluginCall) {
        val amount = call.getInt("amount", 0) ?: 0
        if (amount > 0) {
            db.addManualSteps(amount)
        }
        call.resolve(buildSnapshot())
    }

    @PluginMethod
    fun requestTrackingPermissions(call: PluginCall) {
        pendingPermCall?.resolve(buildSnapshot())
        pendingPermCall = call

        val missing = ArrayList<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !hasActivityPermission()) {
            missing.add(Manifest.permission.ACTIVITY_RECOGNITION)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !hasNotificationPermission()) {
            missing.add(Manifest.permission.POST_NOTIFICATIONS)
        }

        if (missing.isNotEmpty()) {
            runtimePermLauncher.launch(missing.toTypedArray())
        } else {
            promptBatteryOptimizationAndResolve()
        }
    }

    @PluginMethod
    fun syncHealthConnect(call: PluginCall) {
        if (!HealthConnectHelper.isAvailable(context)) {
            call.resolve(buildSnapshot())
            return
        }
        scope.launch {
            val hasPerms = HealthConnectHelper.hasPermissions(context)
            hcGrantedCached = hasPerms
            if (hasPerms) {
                val days = HealthConnectHelper.readLast30Days(context)
                db.importHealthConnectDays(days)
                val snap = buildSnapshot()
                pushSnapshotToWeb(snap)
                call.resolve(snap)
            } else {
                pendingHcCall = call
                bridge.executeOnMainThread {
                    try {
                        healthConnectLauncher.launch(HealthConnectHelper.REQUIRED_PERMISSIONS)
                    } catch (_: Throwable) {
                        pendingHcCall = null
                        call.resolve(buildSnapshot())
                    }
                }
            }
        }
    }

    @PluginMethod
    fun setThemeMode(call: PluginCall) {
        val theme = call.getString("theme", "dark")
        applySystemBarsTheme(theme == "light")
        call.resolve()
    }

    @PluginMethod
    fun triggerHaptic(call: PluginCall) {
        val kind = call.getString("kind", "tap")
        bridge.executeOnMainThread {
            val constant = when (kind) {
                "goal" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    HapticFeedbackConstants.CONFIRM
                } else {
                    HapticFeedbackConstants.LONG_PRESS
                }
                "tab" -> HapticFeedbackConstants.CLOCK_TICK
                else -> HapticFeedbackConstants.KEYBOARD_TAP
            }
            bridge.webView?.performHapticFeedback(constant)
        }
        call.resolve()
    }

    private fun refreshHealthConnectStatusAsync() {
        if (!HealthConnectHelper.isAvailable(context)) {
            hcGrantedCached = false
            return
        }
        scope.launch {
            hcGrantedCached = HealthConnectHelper.hasPermissions(context)
        }
    }

    @SuppressLint("BatteryLife")
    private fun promptBatteryOptimizationAndResolve() {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(context.packageName)) {
            try {
                val intent = Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:${context.packageName}")
                )
                batteryLauncher.launch(intent)
                return
            } catch (_: Throwable) {
                try {
                    batteryLauncher.launch(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                    return
                } catch (_: Throwable) {
                }
            }
        }
        finishPermissionFlow()
    }

    private fun finishPermissionFlow() {
        if (db.isWalking()) {
            if (hasActivityPermission()) {
                StepCounterService.startWalkService(context, uiActive = true)
            }
        } else {
            registerForegroundListenerIfNeeded()
        }
        val snap = buildSnapshot()
        pushSnapshotToWeb(snap)
        pendingPermCall?.resolve(snap)
        pendingPermCall = null
    }

    private fun registerForegroundListenerIfNeeded() {
        if (foregroundListenerRegistered || StepCounterService.isRunning) return
        val sensor = stepSensor ?: return
        if (!hasActivityPermission()) return
        foregroundListenerRegistered = sensorManager.registerListener(
            this,
            sensor,
            SensorManager.SENSOR_DELAY_NORMAL,
            1_000_000
        )
    }

    private fun unregisterForegroundListener() {
        if (!foregroundListenerRegistered) return
        sensorManager.unregisterListener(this)
        foregroundListenerRegistered = false
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event?.sensor?.type != Sensor.TYPE_STEP_COUNTER) return
        val total = event.values.firstOrNull()?.toLong() ?: return
        val delta = db.recordHardwareSteps(total)
        if (delta > 0) {
            pushSnapshotToWeb()
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun pushSnapshotToWeb(precomputed: JSObject? = null) {
        val snap = precomputed ?: buildSnapshot()
        bridge.executeOnMainThread {
            notifyListeners("stepUpdate", snap)
        }
    }

    private fun applySystemBarsTheme(isLight: Boolean) {
        bridge.executeOnMainThread {
            val window = activity?.window ?: return@executeOnMainThread
            val bgColor = if (isLight) 0xFFF7F4EE.toInt() else 0xFF000000.toInt()
            window.decorView.setBackgroundColor(bgColor)
            bridge.webView?.setBackgroundColor(bgColor)
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.isAppearanceLightStatusBars = isLight
            controller.isAppearanceLightNavigationBars = isLight
        }
    }

    private fun hasActivityPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACTIVITY_RECOGNITION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun buildSnapshot(): JSObject {
        val available = stepSensor != null
        val granted = hasActivityPermission()
        val hcAvailable = HealthConnectHelper.isAvailable(context)
        val trackingActive = StepCounterService.isRunning || foregroundListenerRegistered
        val statusText = when {
            !available -> "No Hardware Step Sensor"
            !granted -> "Activity Permission Required"
            StepCounterService.isRunning -> "Live Background Walk Active"
            else -> "Hardware Pedometer Ready"
        }

        val sensorObj = JSObject().apply {
            put("available", available)
            put("permissionGranted", granted)
            put("healthConnectAvailable", hcAvailable)
            put("healthConnectGranted", hcGrantedCached)
            put("trackingActive", trackingActive)
            put("statusText", statusText)
        }
        return db.getSnapshot(sensorObj)
    }
}
