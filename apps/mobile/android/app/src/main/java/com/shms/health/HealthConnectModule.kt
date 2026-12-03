package com.shms.health

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.*
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.facebook.react.bridge.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import kotlin.reflect.KClass

class HealthConnectModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQUEST_HEALTH_PERMISSIONS = 9421
        private const val PROVIDER_PACKAGE_NAME = "com.google.android.apps.healthdata"

        private val METRIC_RECORD_CLASSES: Map<String, KClass<out Record>> = mapOf(
            "heart_rate" to HeartRateRecord::class,
            "spo2" to OxygenSaturationRecord::class,
            "bp" to BloodPressureRecord::class,
            "steps" to StepsRecord::class,
            "sleep" to SleepSessionRecord::class,
            "body_temp" to BodyTemperatureRecord::class,
            "glucose" to BloodGlucoseRecord::class,
            "respiratory_rate" to RespiratoryRateRecord::class
        )

        private fun stageTypeLabel(stageType: Int): String = when (stageType) {
            SleepSessionRecord.STAGE_TYPE_AWAKE -> "awake"
            SleepSessionRecord.STAGE_TYPE_SLEEPING -> "sleeping"
            SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> "out_of_bed"
            SleepSessionRecord.STAGE_TYPE_LIGHT -> "light"
            SleepSessionRecord.STAGE_TYPE_DEEP -> "deep"
            SleepSessionRecord.STAGE_TYPE_REM -> "rem"
            else -> "unknown"
        }
    }

    private val scope = CoroutineScope(Dispatchers.IO)
    private var pendingPermissionPromise: Promise? = null
    private var pendingRequestedMetrics: List<String> = emptyList()
    private val permissionContract = PermissionController.createRequestPermissionResultContract()

    private val activityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != REQUEST_HEALTH_PERMISSIONS) return
            val promise = pendingPermissionPromise
            val requestedMetrics = pendingRequestedMetrics
            pendingPermissionPromise = null
            pendingRequestedMetrics = emptyList()

            if (promise == null) return
            try {
                val grantedPerms = permissionContract.parseResult(resultCode, data)
                promise.resolve(buildPermissionResultMap(requestedMetrics, grantedPerms))
            } catch (e: Exception) {
                promise.reject("PERMISSION_RESULT_ERROR", e.message, e)
            }
        }
    }

    init {
        reactContext.addActivityEventListener(activityEventListener)
    }

    override fun getName(): String = "SHMSHealthConnect"

    private fun resolveClient(): HealthConnectClient? {
        val status = HealthConnectClient.getSdkStatus(reactApplicationContext, PROVIDER_PACKAGE_NAME)
        return if (status == HealthConnectClient.SDK_AVAILABLE) {
            HealthConnectClient.getOrCreate(reactApplicationContext)
        } else {
            null
        }
    }

    private fun permissionForMetric(metricCode: String): String? {
        val recordClass = METRIC_RECORD_CLASSES[metricCode] ?: return null
        return HealthPermission.getReadPermission(recordClass)
    }

    private fun buildPermissionResultMap(metrics: List<String>, grantedPerms: Set<String>): WritableMap {
        val out = Arguments.createMap()
        val perMetric = Arguments.createMap()
        var grantedCount = 0
        for (m in metrics) {
            val perm = permissionForMetric(m)
            val isGranted = perm != null && grantedPerms.contains(perm)
            if (isGranted) grantedCount++
            val entry = Arguments.createMap().apply {
                putBoolean("granted", isGranted)
                putString("permission", perm ?: "")
            }
            perMetric.putMap(m, entry)
        }
        out.putMap("metrics", perMetric)
        out.putInt("granted_count", grantedCount)
        out.putInt("requested_count", metrics.size)
        return out
    }

    private fun zoneOffsetMinutes(offset: ZoneOffset?): Int {
        return offset?.totalSeconds?.div(60) ?: 330
    }

    @ReactMethod
    fun checkAvailability(promise: Promise) {
        try {
            val status = HealthConnectClient.getSdkStatus(reactApplicationContext, PROVIDER_PACKAGE_NAME)
            when (status) {
                HealthConnectClient.SDK_AVAILABLE -> promise.resolve("AVAILABLE")
                HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> promise.resolve("UPDATE_REQUIRED")
                else -> promise.resolve("NOT_AVAILABLE")
            }
        } catch (e: Exception) {
            promise.resolve("NOT_AVAILABLE")
        }
    }

    @ReactMethod
    fun getRequiredPermissions(promise: Promise) {
        val permissions = Arguments.createArray().apply {
            for (metric in METRIC_RECORD_CLASSES.keys) {
                permissionForMetric(metric)?.let { pushString(it) }
            }
        }
        promise.resolve(permissions)
    }

    @ReactMethod
    fun getPermissionStatus(metricCodes: ReadableArray?, promise: Promise) {
        val activeClient = resolveClient()
        if (activeClient == null) {
            promise.reject("UNAVAILABLE", "Health Connect is not available or requires update on this device.")
            return
        }
        val metrics = if (metricCodes != null && metricCodes.size() > 0) {
            (0 until metricCodes.size()).mapNotNull { metricCodes.getString(it) }
        } else {
            METRIC_RECORD_CLASSES.keys.toList()
        }

        scope.launch {
            try {
                val granted = activeClient.permissionController.getGrantedPermissions()
                promise.resolve(buildPermissionResultMap(metrics, granted))
            } catch (e: Exception) {
                promise.reject("PERMISSION_CHECK_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun requestIndividualPermissions(metricCodes: ReadableArray?, promise: Promise) {
        val activeClient = resolveClient()
        if (activeClient == null) {
            promise.reject("UNAVAILABLE", "Health Connect is not available or requires update on this device.")
            return
        }
        val metrics = if (metricCodes != null && metricCodes.size() > 0) {
            (0 until metricCodes.size()).mapNotNull { metricCodes.getString(it) }
        } else {
            METRIC_RECORD_CLASSES.keys.toList()
        }

        val permsToRequest = metrics.mapNotNull { permissionForMetric(it) }.toSet()
        if (permsToRequest.isEmpty()) {
            promise.reject("INVALID_METRICS", "No valid Health Connect metrics were specified.")
            return
        }

        scope.launch {
            try {
                val alreadyGranted = activeClient.permissionController.getGrantedPermissions()
                if (alreadyGranted.containsAll(permsToRequest)) {
                    promise.resolve(buildPermissionResultMap(metrics, alreadyGranted))
                    return@launch
                }

                val activity = currentActivity
                if (activity == null) {
                    promise.reject("NO_ACTIVITY", "Cannot display Health Connect permission prompt without an active screen.")
                    return@launch
                }
                if (pendingPermissionPromise != null) {
                    promise.reject("PERMISSION_IN_PROGRESS", "A Health Connect permission request is already in progress.")
                    return@launch
                }

                pendingPermissionPromise = promise
                pendingRequestedMetrics = metrics
                val intent = permissionContract.createIntent(activity, permsToRequest)
                activity.runOnUiThread {
                    activity.startActivityForResult(intent, REQUEST_HEALTH_PERMISSIONS)
                }
            } catch (e: Exception) {
                pendingPermissionPromise = null
                pendingRequestedMetrics = emptyList()
                promise.reject("PERMISSION_REQUEST_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun openHealthConnectSettings(promise: Promise) {
        try {
            val status = HealthConnectClient.getSdkStatus(reactApplicationContext, PROVIDER_PACKAGE_NAME)
            val intent = if (status == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
                Intent(Intent.ACTION_VIEW).apply {
                    data = Uri.parse("market://details?id=$PROVIDER_PACKAGE_NAME&url=healthconnect%3A%2F%2Fonboarding")
                    setPackage("com.android.vending")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            } else {
                Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            }
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OPEN_SETTINGS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun readRecentTelemetry(
        startTimeIso: String,
        endTimeIso: String,
        metricFilter: ReadableArray?,
        promise: Promise
    ) {
        val activeClient = resolveClient()
        if (activeClient == null) {
            promise.reject("UNAVAILABLE", "Health Connect Client is not available on this device.")
            return
        }

        val allowedFilter: Set<String> = if (metricFilter != null && metricFilter.size() > 0) {
            (0 until metricFilter.size()).mapNotNull { metricFilter.getString(it) }.toSet()
        } else {
            METRIC_RECORD_CLASSES.keys
        }

        scope.launch {
            try {
                val start = Instant.parse(startTimeIso)
                val end = Instant.parse(endTimeIso)
                val range = TimeRangeFilter.between(start, end)
                val grantedPerms = activeClient.permissionController.getGrantedPermissions()

                val records = Arguments.createArray()
                val skippedDenied = Arguments.createArray()

                fun isAuthorized(metric: String): Boolean {
                    if (!allowedFilter.contains(metric)) return false
                    val perm = permissionForMetric(metric) ?: return false
                    val ok = grantedPerms.contains(perm)
                    if (!ok) skippedDenied.pushString(metric)
                    return ok
                }

                // 1. Heart Rate
                if (isAuthorized("heart_rate")) {
                    val hrResponse = activeClient.readRecords(ReadRecordsRequest(HeartRateRecord::class, range))
                    for (record in hrResponse.records) {
                        val originPkg = record.metadata.dataOrigin.packageName
                        val tzMin = zoneOffsetMinutes(record.startZoneOffset)
                        for ((idx, sample) in record.samples.withIndex()) {
                            records.pushMap(Arguments.createMap().apply {
                                putString("metric", "heart_rate")
                                putDouble("value", sample.beatsPerMinute.toDouble())
                                putString("unit", "bpm")
                                putString("measured_at", sample.time.toString())
                                putInt("tz_offset_min", tzMin)
                                putString("source_record_id", "${record.metadata.id}:$idx")
                                putString("origin_app", originPkg)
                                putString("quality", "health_connect")
                            })
                        }
                    }
                }

                // 2. Oxygen Saturation (SpO2)
                if (isAuthorized("spo2")) {
                    val spo2Response = activeClient.readRecords(ReadRecordsRequest(OxygenSaturationRecord::class, range))
                    for (record in spo2Response.records) {
                        records.pushMap(Arguments.createMap().apply {
                            putString("metric", "spo2")
                            putDouble("value", record.percentage.value)
                            putString("unit", "percent")
                            putString("measured_at", record.time.toString())
                            putInt("tz_offset_min", zoneOffsetMinutes(record.zoneOffset))
                            putString("source_record_id", record.metadata.id)
                            putString("origin_app", record.metadata.dataOrigin.packageName)
                            putString("quality", "health_connect")
                        })
                    }
                }

                // 3. Blood Pressure
                if (isAuthorized("bp")) {
                    val bpResponse = activeClient.readRecords(ReadRecordsRequest(BloodPressureRecord::class, range))
                    for (record in bpResponse.records) {
                        val bpMap = Arguments.createMap().apply {
                            putDouble("systolic", record.systolic.inMillimetersOfMercury)
                            putDouble("diastolic", record.diastolic.inMillimetersOfMercury)
                        }
                        records.pushMap(Arguments.createMap().apply {
                            putString("metric", "bp")
                            putMap("value", bpMap)
                            putString("unit", "mmHg")
                            putString("measured_at", record.time.toString())
                            putInt("tz_offset_min", zoneOffsetMinutes(record.zoneOffset))
                            putString("source_record_id", record.metadata.id)
                            putString("origin_app", record.metadata.dataOrigin.packageName)
                            putString("quality", "health_connect")
                        })
                    }
                }

                // 4. Steps
                if (isAuthorized("steps")) {
                    val stepsResponse = activeClient.readRecords(ReadRecordsRequest(StepsRecord::class, range))
                    for (record in stepsResponse.records) {
                        records.pushMap(Arguments.createMap().apply {
                            putString("metric", "steps")
                            putDouble("value", record.count.toDouble())
                            putString("unit", "count")
                            putString("measured_at", record.endTime.toString())
                            putInt("tz_offset_min", zoneOffsetMinutes(record.endZoneOffset ?: record.startZoneOffset))
                            putString("source_record_id", record.metadata.id)
                            putString("origin_app", record.metadata.dataOrigin.packageName)
                            putString("quality", "health_connect")
                        })
                    }
                }

                // 5. Sleep Sessions & Stages (duration in minutes; stages preserved in metadata when exposed)
                if (isAuthorized("sleep")) {
                    val sleepResponse = activeClient.readRecords(ReadRecordsRequest(SleepSessionRecord::class, range))
                    for (record in sleepResponse.records) {
                        val durationMin = Duration.between(record.startTime, record.endTime).toMinutes().toDouble()
                        val stagesArray = Arguments.createArray()
                        for (stage in record.stages) {
                            stagesArray.pushMap(Arguments.createMap().apply {
                                putString("stage", stageTypeLabel(stage.stage))
                                putString("start_time", stage.startTime.toString())
                                putString("end_time", stage.endTime.toString())
                                putDouble("minutes", Duration.between(stage.startTime, stage.endTime).toMinutes().toDouble())
                            })
                        }
                        records.pushMap(Arguments.createMap().apply {
                            putString("metric", "sleep")
                            putDouble("value", durationMin)
                            putString("unit", "minutes")
                            putString("measured_at", record.endTime.toString())
                            putInt("tz_offset_min", zoneOffsetMinutes(record.endZoneOffset ?: record.startZoneOffset))
                            putString("source_record_id", record.metadata.id)
                            putString("origin_app", record.metadata.dataOrigin.packageName)
                            putString("quality", if (record.stages.isNotEmpty()) "health_connect_stages" else "health_connect")
                            if (record.stages.isNotEmpty()) {
                                putArray("sleep_stages", stagesArray)
                            }
                        })
                    }
                }

                // 6. Body Temperature
                if (isAuthorized("body_temp")) {
                    val tempResponse = activeClient.readRecords(ReadRecordsRequest(BodyTemperatureRecord::class, range))
                    for (record in tempResponse.records) {
                        records.pushMap(Arguments.createMap().apply {
                            putString("metric", "body_temp")
                            putDouble("value", record.temperature.inCelsius)
                            putString("unit", "celsius")
                            putString("measured_at", record.time.toString())
                            putInt("tz_offset_min", zoneOffsetMinutes(record.zoneOffset))
                            putString("source_record_id", record.metadata.id)
                            putString("origin_app", record.metadata.dataOrigin.packageName)
                            putString("quality", "health_connect")
                        })
                    }
                }

                // 7. Blood Glucose
                if (isAuthorized("glucose")) {
                    val gluResponse = activeClient.readRecords(ReadRecordsRequest(BloodGlucoseRecord::class, range))
                    for (record in gluResponse.records) {
                        records.pushMap(Arguments.createMap().apply {
                            putString("metric", "glucose")
                            putDouble("value", record.level.inMilligramsPerDeciliter)
                            putString("unit", "mg_dl")
                            putString("measured_at", record.time.toString())
                            putInt("tz_offset_min", zoneOffsetMinutes(record.zoneOffset))
                            putString("source_record_id", record.metadata.id)
                            putString("origin_app", record.metadata.dataOrigin.packageName)
                            putString("quality", "health_connect")
                        })
                    }
                }

                // 8. Respiratory Rate
                if (isAuthorized("respiratory_rate")) {
                    val rrResponse = activeClient.readRecords(ReadRecordsRequest(RespiratoryRateRecord::class, range))
                    for (record in rrResponse.records) {
                        records.pushMap(Arguments.createMap().apply {
                            putString("metric", "respiratory_rate")
                            putDouble("value", record.rate)
                            putString("unit", "breaths_min")
                            putString("measured_at", record.time.toString())
                            putInt("tz_offset_min", zoneOffsetMinutes(record.zoneOffset))
                            putString("source_record_id", record.metadata.id)
                            putString("origin_app", record.metadata.dataOrigin.packageName)
                            putString("quality", "health_connect")
                        })
                    }
                }

                val payload = Arguments.createMap().apply {
                    putArray("records", records)
                    putArray("permission_denied_metrics", skippedDenied)
                }
                promise.resolve(payload)
            } catch (e: Exception) {
                promise.reject("READ_ERROR", e.message, e)
            }
        }
    }
}
