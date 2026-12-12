package app.stride.tracker

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt

class StrideDatabaseHelper private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    companion object {
        private const val DB_NAME = "stride.db"
        private const val DB_VERSION = 1

        @Volatile
        private var instance: StrideDatabaseHelper? = null

        fun getInstance(context: Context): StrideDatabaseHelper {
            return instance ?: synchronized(this) {
                instance ?: StrideDatabaseHelper(context).also { instance = it }
            }
        }

        fun todayDateKey(): String =
            SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

        fun nowIso(): String =
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US).format(Date())

        fun calcActiveMinutes(steps: Int): Int =
            if (steps <= 0) 0 else max(1, (steps / 128.0).roundToInt())

        private fun defaultAutoTitle(): String {
            val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
            return when {
                hour < 11 -> "Morning Walk"
                hour < 15 -> "Midday Walk"
                hour < 18 -> "Afternoon Walk"
                else -> "Evening Stride"
            }
        }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE daily_records (
                date TEXT PRIMARY KEY,
                steps INTEGER NOT NULL DEFAULT 0,
                goal_at_date INTEGER NOT NULL DEFAULT 15000,
                active_minutes INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE movement_sessions (
                id TEXT PRIMARY KEY,
                date TEXT NOT NULL,
                title TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                steps INTEGER NOT NULL DEFAULT 0,
                source TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX idx_sessions_date ON movement_sessions(date)")
        db.execSQL(
            """
            CREATE TABLE user_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                daily_goal INTEGER NOT NULL DEFAULT 15000,
                stride_cm INTEGER NOT NULL DEFAULT 76,
                theme TEXT NOT NULL DEFAULT 'dark',
                lifetime_offset_steps INTEGER NOT NULL DEFAULT 0,
                dev_quick_add INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE sensor_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                last_sensor_total INTEGER NOT NULL DEFAULT -1,
                active_session_id TEXT,
                active_date TEXT NOT NULL,
                last_auto_session_id TEXT,
                last_auto_at_ms INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )

        val today = todayDateKey()
        db.execSQL(
            "INSERT INTO user_settings (id, daily_goal, stride_cm, theme, lifetime_offset_steps, dev_quick_add) VALUES (1, 15000, 76, 'dark', 0, 0)"
        )
        db.execSQL(
            "INSERT INTO sensor_state (id, last_sensor_total, active_session_id, active_date, last_auto_session_id, last_auto_at_ms) VALUES (1, -1, NULL, ?, NULL, 0)",
            arrayOf(today)
        )
        db.execSQL(
            "INSERT INTO daily_records (date, steps, goal_at_date, active_minutes, updated_at) VALUES (?, 0, 15000, 0, ?)",
            arrayOf(today, nowIso())
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    @Synchronized
    fun recordHardwareSteps(currentTotal: Long): Int {
        val db = writableDatabase
        val today = todayDateKey()
        db.beginTransaction()
        try {
            ensureRolloverLocked(db, today)
            var lastTotal = -1L
            db.rawQuery("SELECT last_sensor_total FROM sensor_state WHERE id = 1", null).use { c ->
                if (c.moveToFirst()) lastTotal = c.getLong(0)
            }

            val delta: Long = when {
                lastTotal < 0L -> 0L
                currentTotal < lastTotal -> currentTotal // Device rebooted
                else -> currentTotal - lastTotal
            }

            val sv = ContentValues().apply {
                put("last_sensor_total", currentTotal)
            }
            db.update("sensor_state", sv, "id = 1", null)

            val deltaInt = delta.coerceAtLeast(0L).coerceAtMost(200_000L).toInt()
            if (deltaInt > 0) {
                applyStepDeltaLocked(db, today, deltaInt, fromSensor = true)
            }
            db.setTransactionSuccessful()
            return deltaInt
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun addManualSteps(amount: Int) {
        if (amount <= 0) return
        val db = writableDatabase
        val today = todayDateKey()
        db.beginTransaction()
        try {
            ensureRolloverLocked(db, today)
            applyStepDeltaLocked(db, today, amount, fromSensor = false)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun toggleLiveWalk(): Boolean {
        val db = writableDatabase
        val today = todayDateKey()
        db.beginTransaction()
        try {
            ensureRolloverLocked(db, today)
            var activeId: String? = null
            db.rawQuery("SELECT active_session_id FROM sensor_state WHERE id = 1", null).use { c ->
                if (c.moveToFirst() && !c.isNull(0)) activeId = c.getString(0)
            }

            val now = nowIso()
            val isNowWalking: Boolean
            if (activeId != null) {
                val cv = ContentValues().apply { put("ended_at", now) }
                db.update("movement_sessions", cv, "id = ?", arrayOf(activeId))
                val sv = ContentValues().apply { putNull("active_session_id") }
                db.update("sensor_state", sv, "id = 1", null)
                isNowWalking = false
            } else {
                val newId = UUID.randomUUID().toString()
                val cv = ContentValues().apply {
                    put("id", newId)
                    put("date", today)
                    put("title", "Live Walk Session")
                    put("started_at", now)
                    putNull("ended_at")
                    put("steps", 0)
                    put("source", "live")
                }
                db.insert("movement_sessions", null, cv)
                val sv = ContentValues().apply { put("active_session_id", newId) }
                db.update("sensor_state", sv, "id = 1", null)
                isNowWalking = true
            }

            db.setTransactionSuccessful()
            return isNowWalking
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun pauseActiveWalkIfRunning(): Boolean {
        val db = writableDatabase
        val today = todayDateKey()
        db.beginTransaction()
        try {
            ensureRolloverLocked(db, today)
            var activeId: String? = null
            db.rawQuery("SELECT active_session_id FROM sensor_state WHERE id = 1", null).use { c ->
                if (c.moveToFirst() && !c.isNull(0)) activeId = c.getString(0)
            }
            if (activeId == null) {
                db.setTransactionSuccessful()
                return false
            }
            val cv = ContentValues().apply { put("ended_at", nowIso()) }
            db.update("movement_sessions", cv, "id = ?", arrayOf(activeId))
            val sv = ContentValues().apply { putNull("active_session_id") }
            db.update("sensor_state", sv, "id = 1", null)
            db.setTransactionSuccessful()
            return true
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun isWalking(): Boolean {
        val db = readableDatabase
        ensureRolloverIfNeededReadOnly(db)
        db.rawQuery("SELECT active_session_id FROM sensor_state WHERE id = 1", null).use { c ->
            return c.moveToFirst() && !c.isNull(0)
        }
    }

    @Synchronized
    fun getTodayAndWalkSteps(): Pair<Int, Int> {
        val db = readableDatabase
        val today = todayDateKey()
        var todaySteps = 0
        var walkSteps = 0
        db.rawQuery("SELECT steps FROM daily_records WHERE date = ?", arrayOf(today)).use { c ->
            if (c.moveToFirst()) todaySteps = c.getInt(0)
        }
        db.rawQuery(
            """
            SELECT m.steps FROM movement_sessions m
            INNER JOIN sensor_state s ON s.active_session_id = m.id
            WHERE s.id = 1
            """.trimIndent(),
            null
        ).use { c ->
            if (c.moveToFirst()) walkSteps = c.getInt(0)
        }
        return Pair(todaySteps, walkSteps)
    }

    @Synchronized
    fun updateSettings(
        dailyGoal: Int?,
        strideCm: Int?,
        theme: String?,
        devQuickAdd: Boolean?,
    ) {
        val db = writableDatabase
        val today = todayDateKey()
        db.beginTransaction()
        try {
            ensureRolloverLocked(db, today)
            val cv = ContentValues()
            if (dailyGoal != null) cv.put("daily_goal", dailyGoal.coerceIn(8000, 25000))
            if (strideCm != null) cv.put("stride_cm", strideCm.coerceIn(65, 90))
            if (theme != null) cv.put("theme", if (theme == "light") "light" else "dark")
            if (devQuickAdd != null) cv.put("dev_quick_add", if (devQuickAdd) 1 else 0)
            if (cv.size() > 0) {
                db.update("user_settings", cv, "id = 1", null)
            }
            if (dailyGoal != null) {
                val dv = ContentValues().apply {
                    put("goal_at_date", dailyGoal.coerceIn(8000, 25000))
                    put("updated_at", nowIso())
                }
                db.update("daily_records", dv, "date = ?", arrayOf(today))
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun importHealthConnectDays(daySteps: Map<String, Int>) {
        if (daySteps.isEmpty()) return
        val db = writableDatabase
        val today = todayDateKey()
        db.beginTransaction()
        try {
            ensureRolloverLocked(db, today)
            val goal = getDailyGoalLocked(db)
            val now = nowIso()

            for ((date, hcSteps) in daySteps) {
                if (hcSteps <= 0) continue
                var existing = -1
                db.rawQuery("SELECT steps FROM daily_records WHERE date = ?", arrayOf(date)).use { c ->
                    if (c.moveToFirst()) existing = c.getInt(0)
                }
                val merged = max(existing.coerceAtLeast(0), hcSteps)
                if (existing < 0) {
                    val cv = ContentValues().apply {
                        put("date", date)
                        put("steps", merged)
                        put("goal_at_date", goal)
                        put("active_minutes", calcActiveMinutes(merged))
                        put("updated_at", now)
                    }
                    db.insert("daily_records", null, cv)
                } else if (merged > existing) {
                    val cv = ContentValues().apply {
                        put("steps", merged)
                        put("active_minutes", calcActiveMinutes(merged))
                        put("updated_at", now)
                    }
                    db.update("daily_records", cv, "date = ?", arrayOf(date))
                }
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun getSnapshot(sensorStatus: JSObject): JSObject {
        val db = writableDatabase
        val today = todayDateKey()
        db.beginTransaction()
        try {
            ensureRolloverLocked(db, today)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }

        val settingsObj = JSObject()
        var dailyGoal = 15000
        db.rawQuery(
            "SELECT daily_goal, stride_cm, theme, lifetime_offset_steps, dev_quick_add FROM user_settings WHERE id = 1",
            null
        ).use { c ->
            if (c.moveToFirst()) {
                dailyGoal = c.getInt(0)
                settingsObj.put("dailyGoal", dailyGoal)
                settingsObj.put("strideCm", c.getInt(1))
                settingsObj.put("theme", c.getString(2))
                settingsObj.put("lifetimeOffsetSteps", c.getInt(3))
                settingsObj.put("devQuickAdd", c.getInt(4) == 1)
            }
        }

        val recordsArray = JSArray()
        val recordsMap = HashMap<String, Int>()
        var bestObj: JSObject? = null
        var bestSteps = 0

        db.rawQuery(
            "SELECT date, steps, goal_at_date, active_minutes, updated_at FROM daily_records ORDER BY date ASC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                val date = c.getString(0)
                val steps = c.getInt(1)
                val goalAtDate = c.getInt(2)
                val activeMinutes = c.getInt(3)
                val updatedAt = c.getString(4)

                recordsMap[date] = steps

                val rec = JSObject().apply {
                    put("date", date)
                    put("steps", steps)
                    put("goalAtDate", goalAtDate)
                    put("activeMinutes", activeMinutes)
                    put("updatedAt", updatedAt)
                }
                recordsArray.put(rec)

                if (steps > bestSteps) {
                    bestSteps = steps
                    bestObj = rec
                }
            }
        }

        val sessionsArray = JSArray()
        db.rawQuery(
            "SELECT id, date, title, started_at, ended_at, steps, source FROM movement_sessions WHERE date = ? ORDER BY started_at DESC",
            arrayOf(today)
        ).use { c ->
            while (c.moveToNext()) {
                val s = JSObject().apply {
                    put("id", c.getString(0))
                    put("date", c.getString(1))
                    put("title", c.getString(2))
                    put("startedAt", c.getString(3))
                    if (c.isNull(4)) put("endedAt", JSONObject.NULL) else put("endedAt", c.getString(4))
                    put("steps", c.getInt(5))
                    put("source", c.getString(6))
                }
                sessionsArray.put(s)
            }
        }

        var activeSessionId: String? = null
        db.rawQuery("SELECT active_session_id FROM sensor_state WHERE id = 1", null).use { c ->
            if (c.moveToFirst() && !c.isNull(0)) activeSessionId = c.getString(0)
        }

        val streak = computeStreak(today, recordsMap, dailyGoal)

        return JSObject().apply {
            put("todayDate", today)
            put("settings", settingsObj)
            put("records", recordsArray)
            put("sessions", sessionsArray)
            put("isWalking", activeSessionId != null)
            if (activeSessionId == null) put("activeSessionId", JSONObject.NULL) else put("activeSessionId", activeSessionId)
            put("streak", streak)
            if (bestObj == null) put("personalBest", JSONObject.NULL) else put("personalBest", bestObj)
            put("sensor", sensorStatus)
        }
    }

    private fun ensureRolloverIfNeededReadOnly(db: SQLiteDatabase) {
        val today = todayDateKey()
        var activeDate = today
        db.rawQuery("SELECT active_date FROM sensor_state WHERE id = 1", null).use { c ->
            if (c.moveToFirst()) activeDate = c.getString(0)
        }
        if (activeDate != today) {
            writableDatabase.let { wdb ->
                wdb.beginTransaction()
                try {
                    ensureRolloverLocked(wdb, today)
                    wdb.setTransactionSuccessful()
                } finally {
                    wdb.endTransaction()
                }
            }
        }
    }

    private fun ensureRolloverLocked(db: SQLiteDatabase, today: String) {
        val goal = getDailyGoalLocked(db)
        var hasToday = false
        db.rawQuery("SELECT 1 FROM daily_records WHERE date = ?", arrayOf(today)).use { c ->
            hasToday = c.moveToFirst()
        }
        if (!hasToday) {
            val cv = ContentValues().apply {
                put("date", today)
                put("steps", 0)
                put("goal_at_date", goal)
                put("active_minutes", 0)
                put("updated_at", nowIso())
            }
            db.insert("daily_records", null, cv)
        }

        var activeSessionId: String? = null
        var activeDate = today
        db.rawQuery("SELECT active_session_id, active_date FROM sensor_state WHERE id = 1", null).use { c ->
            if (c.moveToFirst()) {
                if (!c.isNull(0)) activeSessionId = c.getString(0)
                activeDate = c.getString(1)
            }
        }

        if (activeDate != today) {
            if (activeSessionId != null) {
                var sessionDate: String? = null
                db.rawQuery(
                    "SELECT date FROM movement_sessions WHERE id = ?",
                    arrayOf(activeSessionId)
                ).use { c ->
                    if (c.moveToFirst()) sessionDate = c.getString(0)
                }
                if (sessionDate != null && sessionDate != today) {
                    val cv = ContentValues().apply { put("ended_at", nowIso()) }
                    db.update("movement_sessions", cv, "id = ?", arrayOf(activeSessionId))
                    val sv = ContentValues().apply {
                        putNull("active_session_id")
                        putNull("last_auto_session_id")
                        put("last_auto_at_ms", 0L)
                    }
                    db.update("sensor_state", sv, "id = 1", null)
                }
            }
            val sv = ContentValues().apply {
                put("active_date", today)
                putNull("last_auto_session_id")
                put("last_auto_at_ms", 0L)
            }
            db.update("sensor_state", sv, "id = 1", null)
        }
    }

    private fun getDailyGoalLocked(db: SQLiteDatabase): Int {
        db.rawQuery("SELECT daily_goal FROM user_settings WHERE id = 1", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 15000
        }
    }

    private fun applyStepDeltaLocked(
        db: SQLiteDatabase,
        today: String,
        delta: Int,
        fromSensor: Boolean,
    ) {
        var currentSteps = 0
        db.rawQuery("SELECT steps FROM daily_records WHERE date = ?", arrayOf(today)).use { c ->
            if (c.moveToFirst()) currentSteps = c.getInt(0)
        }

        val newSteps = currentSteps + delta
        val now = nowIso()
        val dv = ContentValues().apply {
            put("steps", newSteps)
            put("active_minutes", calcActiveMinutes(newSteps))
            put("updated_at", now)
        }
        db.update("daily_records", dv, "date = ?", arrayOf(today))

        var activeSessionId: String? = null
        var lastAutoId: String? = null
        var lastAutoAtMs = 0L
        db.rawQuery(
            "SELECT active_session_id, last_auto_session_id, last_auto_at_ms FROM sensor_state WHERE id = 1",
            null
        ).use { c ->
            if (c.moveToFirst()) {
                if (!c.isNull(0)) activeSessionId = c.getString(0)
                if (!c.isNull(1)) lastAutoId = c.getString(1)
                lastAutoAtMs = c.getLong(2)
            }
        }

        if (activeSessionId != null) {
            db.execSQL(
                "UPDATE movement_sessions SET steps = steps + ? WHERE id = ?",
                arrayOf(delta, activeSessionId)
            )
            return
        }

        val nowMs = System.currentTimeMillis()
        if (fromSensor) {
            // Group bursts within 15 minutes into a single MovementSession.
            val canMerge = lastAutoId != null && (nowMs - lastAutoAtMs) <= 15 * 60_000L
            if (canMerge) {
                db.execSQL(
                    "UPDATE movement_sessions SET steps = steps + ?, ended_at = ? WHERE id = ? AND date = ?",
                    arrayOf(delta, now, lastAutoId, today)
                )
                val sv = ContentValues().apply { put("last_auto_at_ms", nowMs) }
                db.update("sensor_state", sv, "id = 1", null)
            } else {
                val newAutoId = UUID.randomUUID().toString()
                val cv = ContentValues().apply {
                    put("id", newAutoId)
                    put("date", today)
                    put("title", defaultAutoTitle())
                    put("started_at", now)
                    put("ended_at", now)
                    put("steps", delta)
                    put("source", "auto")
                }
                db.insert("movement_sessions", null, cv)
                val sv = ContentValues().apply {
                    put("last_auto_session_id", newAutoId)
                    put("last_auto_at_ms", nowMs)
                }
                db.update("sensor_state", sv, "id = 1", null)
            }
        } else {
            var manualId: String? = null
            db.rawQuery(
                "SELECT id FROM movement_sessions WHERE date = ? AND source = 'auto' AND title = 'Manual Entry' LIMIT 1",
                arrayOf(today)
            ).use { c ->
                if (c.moveToFirst()) manualId = c.getString(0)
            }
            if (manualId != null) {
                db.execSQL(
                    "UPDATE movement_sessions SET steps = steps + ?, ended_at = ? WHERE id = ?",
                    arrayOf(delta, now, manualId)
                )
            } else {
                val cv = ContentValues().apply {
                    put("id", UUID.randomUUID().toString())
                    put("date", today)
                    put("title", "Manual Entry")
                    put("started_at", now)
                    put("ended_at", now)
                    put("steps", delta)
                    put("source", "auto")
                }
                db.insert("movement_sessions", null, cv)
            }
        }
    }

    private fun computeStreak(
        today: String,
        recordsMap: Map<String, Int>,
        dailyGoal: Int,
    ): Int {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val cal = Calendar.getInstance()
        val todaySteps = recordsMap[today] ?: 0
        if (todaySteps < dailyGoal) {
            cal.add(Calendar.DAY_OF_YEAR, -1)
        }
        var streak = 0
        while (true) {
            val key = sdf.format(cal.time)
            val steps = recordsMap[key] ?: 0
            if (steps < dailyGoal) break
            streak++
            cal.add(Calendar.DAY_OF_YEAR, -1)
        }
        return streak
    }
}
