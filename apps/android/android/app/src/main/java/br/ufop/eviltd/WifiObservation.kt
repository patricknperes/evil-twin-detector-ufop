package br.ufop.eviltd

import android.net.wifi.ScanResult
import android.os.SystemClock
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import java.time.Instant
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

internal data class WifiObservation(
    val observationId: String,
    val scanId: String,
    val capturedAtUtc: String,
    val ssid: String?,
    val bssid: String?,
    val signalDbm: Int?,
    val channel: Int?,
    val frequencyMhz: Int?,
    val security: String?,
    val rawCapabilities: String?,
    val availability: JSObject,
    val quality: List<String>,
    val cached: Boolean,
    val ageMs: Long?
) {
    fun toJs(): JSObject = JSObject().apply {
        put("observation_id", observationId)
        put("scan_id", scanId)
        put("captured_at_utc", capturedAtUtc)
        put("platform", "ANDROID")
        put("collector_version", "android-wifimanager-1.0")
        put("interface_id", "android:wifi")
        put("ssid", ssid ?: JSONObject.NULL)
        put("bssid", bssid ?: JSONObject.NULL)
        put("signal_dbm", signalDbm ?: JSONObject.NULL)
        put("channel", channel ?: JSONObject.NULL)
        put("frequency_mhz", frequencyMhz ?: JSONObject.NULL)
        put("security_protocol", security ?: JSONObject.NULL)
        put("authentication_type", JSONObject.NULL)
        put("cipher", JSONObject.NULL)
        put("is_connected", JSONObject.NULL)
        put("raw_metadata", JSObject().apply {
            put("capabilities", rawCapabilities ?: JSONObject.NULL)
            put("age_ms", ageMs ?: JSONObject.NULL)
            put("scan_source", "WIFI_MANAGER_SCAN_RESULTS")
        })
        put("availability_flags", availability)
        put("quality_flags", JSArray(quality))
        put("is_cached", cached)
    }
}

internal object WifiNormalizer {
    private val mac = Regex("(?i)^[0-9a-f]{2}(:[0-9a-f]{2}){5}$")

    fun channel(freq: Int): Int? = when {
        freq == 2484 -> 14
        freq in 2412..2472 && (freq - 2407) % 5 == 0 -> (freq - 2407) / 5
        freq == 5935 -> 2
        freq in 5160..5895 && (freq - 5000) % 5 == 0 -> (freq - 5000) / 5
        freq in 5955..7115 && (freq - 5950) % 5 == 0 -> (freq - 5950) / 5
        else -> null
    }

    fun security(capabilities: String?): String? {
        if (capabilities.isNullOrBlank()) return null
        val c = capabilities.uppercase(Locale.ROOT)
        return when {
            "SAE" in c && "PSK" in c -> "WPA2_WPA3_TRANSITION"
            "SAE" in c -> "WPA3_PERSONAL"
            "OWE" in c -> "OWE"
            "WPA3" in c || "EAP_SUITE_B" in c -> "WPA3_ENTERPRISE"
            "WPA2" in c || "RSN" in c -> "WPA2"
            "WPA-" in c || "WPA_" in c -> "WPA"
            "WEP" in c -> "WEP"
            "ESS" in c && !("PSK" in c || "EAP" in c) -> "OPEN"
            else -> null
        }
    }

    @Suppress("DEPRECATION")
    fun fromResult(scanId: String, scannedAt: String, result: ScanResult, updated: Boolean): WifiObservation {
        val flags = JSObject()
        val quality = mutableListOf<String>()
        val ssid = result.SSID.takeIf { it.isNotEmpty() && it != "<unknown ssid>" }
        val bssid = result.BSSID?.uppercase(Locale.ROOT)?.takeIf { mac.matches(it) }
        val rssi = result.level.takeIf { it in -127..0 }
        val frequency = result.frequency.takeIf { it in 2300..7200 }
        val channel = frequency?.let(::channel)
        val security = security(result.capabilities)
        val ageMs = if (result.timestamp > 0L) {
            (SystemClock.elapsedRealtime() - result.timestamp / 1000L).coerceAtLeast(0L)
        } else null
        val cached = !updated || ageMs == null || ageMs > 30000L
        if (cached) quality.add("POSSIBLY_CACHED")
        if (ssid == null) {flags.put("ssid", "HIDDEN_OR_EMPTY_SSID");quality.add("HIDDEN_SSID")}
        if (bssid == null) flags.put("bssid", "INVALID_OR_UNAVAILABLE_BSSID")
        if (rssi == null) flags.put("signal_dbm", "INVALID_ANDROID_RSSI")
        if (frequency == null) flags.put("frequency_mhz", "UNSUPPORTED_OR_UNAVAILABLE_FREQUENCY")
        if (channel == null) {flags.put("channel", "FREQUENCY_NOT_MAPPABLE");quality.add("CHANNEL_UNAVAILABLE")}
        if (security == null) {flags.put("security_protocol", "CAPABILITIES_UNRECOGNIZED");quality.add("SECURITY_UNPARSED")}
        flags.put("authentication_type", "NOT_RELIABLY_DISTINGUISHABLE_FROM_CAPABILITIES")
        flags.put("cipher", "NOT_RELIABLY_DISTINGUISHABLE_FROM_CAPABILITIES")
        flags.put("is_connected", "SCAN_RESULT_DOES_NOT_IDENTIFY_CONNECTED_BSSID")
        return WifiObservation(UUID.randomUUID().toString(), scanId, scannedAt, ssid, bssid,
            rssi, channel, frequency, security, result.capabilities, flags, quality, cached, ageMs)
    }
}
