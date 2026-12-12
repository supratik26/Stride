package app.stride.tracker

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.text.NumberFormat
import java.util.Locale

class StepCounterService : Service(), SensorEventListener {

    companion object {
        const val ACTION_START_WALK = "app.stride.tracker.ACTION_START_WALK"
        const val ACTION_PAUSE_WALK = "app.stride.tracker.ACTION_PAUSE_WALK"
        const val ACTION_FLUSH = "app.stride.tracker.ACTION_FLUSH"
        const val ACTION_UI_MODE = "app.stride.tracker.ACTION_UI_MODE"
        const val EXTRA_UI_ACTIVE = "ui_active"
        const val ACTION_STEP_BROADCAST = "app.stride.tracker.STEP_UPDATED"

        private const val CHANNEL_ID = "stride_walk_channel"
        private const val NOTIF_ID = 1001
        private const val FG_BATCH_US = 1_000_000 // 1s when app UI is open
        private const val BG_BATCH_US = 10_000_000 // 10s hardware FIFO batching when screen off/bg
        private const val NOTIF_THROTTLE_MS = 25_000L
        private const val NOTIF_STEP_THRESHOLD = 40

        @Volatile
        var isRunning: Boolean = false
            private set

        fun startWalkService(context: Context, uiActive: Boolean = true) {
            val intent = Intent(context, StepCounterService::class.java)
                .setAction(ACTION_START_WALK)
                .putExtra(EXTRA_UI_ACTIVE, uiActive)
            ContextCompat.startForegroundService(context, intent)
        }

        fun pauseWalkService(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, StepCounterService::class.java).setAction(ACTION_PAUSE_WALK)
            context.startService(intent)
        }

        fun setUiMode(context: Context, uiActive: Boolean) {
            if (!isRunning) return
            val intent = Intent(context, StepCounterService::class.java)
                .setAction(ACTION_UI_MODE)
                .putExtra(EXTRA_UI_ACTIVE, uiActive)
            context.startService(intent)
        }

        fun flushService(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, StepCounterService::class.java).setAction(ACTION_FLUSH)
            context.startService(intent)
        }
    }

    private lateinit var sensorManager: SensorManager
    private var stepSensor: Sensor? = null
    private lateinit var db: StrideDatabaseHelper
    private var listenerRegistered = false
    private var currentLatencyUs = BG_BATCH_US
    private var lastNotifAtMs = 0L
    private var lastNotifSteps = -1

    override fun onCreate() {
        super.onCreate()
        db = StrideDatabaseHelper.getInstance(this)
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        stepSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PAUSE_WALK -> {
                if (listenerRegistered) {
                    sensorManager.flush(this)
                    sensorManager.unregisterListener(this)
                    listenerRegistered = false
                }
                db.pauseActiveWalkIfRunning()
                isRunning = false
                sendBroadcast(Intent(ACTION_STEP_BROADCAST).setPackage(packageName))
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_FLUSH -> {
                if (listenerRegistered) {
                    sensorManager.flush(this)
                }
                return START_STICKY
            }
            ACTION_UI_MODE -> {
                val uiActive = intent.getBooleanExtra(EXTRA_UI_ACTIVE, false)
                val targetLatency = if (uiActive) FG_BATCH_US else BG_BATCH_US
                if (targetLatency != currentLatencyUs) {
                    currentLatencyUs = targetLatency
                    reregisterListener(flushFirst = uiActive)
                } else if (uiActive && listenerRegistered) {
                    sensorManager.flush(this)
                }
                return START_STICKY
            }
            else -> {
                if (!hasActivityPermission()) {
                    isRunning = false
                    stopSelf()
                    return START_NOT_STICKY
                }
                val uiActive = intent?.getBooleanExtra(EXTRA_UI_ACTIVE, true) ?: true
                currentLatencyUs = if (uiActive) FG_BATCH_US else BG_BATCH_US
                isRunning = true
                val (todaySteps, walkSteps) = db.getTodayAndWalkSteps()
                val notification = buildNotification(todaySteps, walkSteps)
                val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH
                } else {
                    0
                }
                ServiceCompat.startForeground(this, NOTIF_ID, notification, fgType)
                lastNotifAtMs = System.currentTimeMillis()
                lastNotifSteps = todaySteps
                reregisterListener(flushFirst = false)
                return START_STICKY
            }
        }
    }

    private fun hasActivityPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACTIVITY_RECOGNITION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun reregisterListener(flushFirst: Boolean) {
        val sensor = stepSensor ?: return
        if (listenerRegistered) {
            if (flushFirst) sensorManager.flush(this)
            sensorManager.unregisterListener(this)
            listenerRegistered = false
        }
        listenerRegistered = sensorManager.registerListener(
            this,
            sensor,
            SensorManager.SENSOR_DELAY_NORMAL,
            currentLatencyUs
        )
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event?.sensor?.type != Sensor.TYPE_STEP_COUNTER) return
        val total = event.values.firstOrNull()?.toLong() ?: return
        val delta = db.recordHardwareSteps(total)
        if (delta > 0) {
            sendBroadcast(Intent(ACTION_STEP_BROADCAST).setPackage(packageName))
            maybeUpdateNotification()
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun maybeUpdateNotification() {
        val now = System.currentTimeMillis()
        val (todaySteps, walkSteps) = db.getTodayAndWalkSteps()
        val stepDiff = kotlin.math.abs(todaySteps - lastNotifSteps)
        if ((now - lastNotifAtMs) < NOTIF_THROTTLE_MS && stepDiff < NOTIF_STEP_THRESHOLD) {
            return
        }
        lastNotifAtMs = now
        lastNotifSteps = todaySteps
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification(todaySteps, walkSteps))
    }

    private fun buildNotification(todaySteps: Int, walkSteps: Int): Notification {
        val fmt = NumberFormat.getNumberInstance(Locale.US)
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val pauseIntent = Intent(this, StepCounterService::class.java).setAction(ACTION_PAUSE_WALK)
        val pausePending = PendingIntent.getService(
            this,
            1,
            pauseIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val text = if (walkSteps > 0) {
            "${fmt.format(walkSteps)} session steps · ${fmt.format(todaySteps)} today"
        } else {
            "${fmt.format(todaySteps)} steps today · tracking in background"
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_stride)
            .setContentTitle("Stride · Live Walk")
            .setContentText(text)
            .setContentIntent(contentPending)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(0, "Pause", pausePending)
            .build()
    }

    private fun createNotificationChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Active Walk Tracking",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Silent ongoing notification while a live walk is active"
            setShowBadge(false)
            enableLights(false)
            enableVibration(false)
        }
        nm.createNotificationChannel(channel)
    }

    override fun onDestroy() {
        if (listenerRegistered) {
            sensorManager.unregisterListener(this)
            listenerRegistered = false
        }
        isRunning = false
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
