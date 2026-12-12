package app.stride.tracker

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.format.DateTimeFormatter

object HealthConnectHelper {

    val REQUIRED_PERMISSIONS: Set<String> = setOf(
        HealthPermission.getReadPermission(StepsRecord::class)
    )

    fun isAvailable(context: Context): Boolean {
        return try {
            HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE
        } catch (_: Throwable) {
            false
        }
    }

    suspend fun hasPermissions(context: Context): Boolean {
        if (!isAvailable(context)) return false
        return try {
            val client = HealthConnectClient.getOrCreate(context)
            val granted = client.permissionController.getGrantedPermissions()
            granted.containsAll(REQUIRED_PERMISSIONS)
        } catch (_: Throwable) {
            false
        }
    }

    suspend fun readLast30Days(context: Context): Map<String, Int> {
        if (!isAvailable(context)) return emptyMap()
        return try {
            val client = HealthConnectClient.getOrCreate(context)
            val end = LocalDateTime.now()
            val start = LocalDate.now().minusDays(29).atStartOfDay()
            val request = AggregateGroupByPeriodRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(start, end),
                timeRangeSlicer = Period.ofDays(1)
            )
            val buckets = client.aggregateGroupByPeriod(request)
            val fmt = DateTimeFormatter.ISO_LOCAL_DATE
            val out = LinkedHashMap<String, Int>()
            for (bucket in buckets) {
                val total = (bucket.result[StepsRecord.COUNT_TOTAL] ?: 0L).toInt()
                if (total > 0) {
                    out[bucket.startTime.toLocalDate().format(fmt)] = total
                }
            }
            out
        } catch (_: Throwable) {
            emptyMap()
        }
    }
}
