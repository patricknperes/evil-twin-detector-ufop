package br.ufop.eviltd

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.wifi.ScanResult
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.util.concurrent.atomic.AtomicBoolean

internal data class ScanCapture(val results: List<ScanResult>, val updated: Boolean, val code: String?)

/** Uses the platform scan broadcast; never invents that cached results are fresh. */
internal class WifiCollector(private val context: Context) {
    private val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private val handler = Handler(Looper.getMainLooper())
    private var receiver: BroadcastReceiver? = null
    private var timeout: Runnable? = null
    private val running = AtomicBoolean(false)

    fun wifiEnabled() = wifi.isWifiEnabled

    @SuppressLint("MissingPermission")
    fun start(onComplete: (ScanCapture) -> Unit): Boolean {
        if (!running.compareAndSet(false, true)) return false
        handler.post {
            var finished = false
            fun finish(updated: Boolean, code: String?) {
                if (finished) return
                finished = true
                val data = try { wifi.scanResults.orEmpty().toList() } catch (_: SecurityException) { emptyList() }
                stopReceiver()
                onComplete(ScanCapture(data, updated, code))
            }
            try {
                val listener = object : BroadcastReceiver() {
                    override fun onReceive(ctx: Context?, intent: Intent?) {
                        if (intent?.action == WifiManager.SCAN_RESULTS_AVAILABLE_ACTION) {
                            val updated = intent.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED, false)
                            finish(updated, if (updated) null else "SCAN_RESULTS_NOT_UPDATED")
                        }
                    }
                }
                receiver = listener
                val filter = IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION)
                if (Build.VERSION.SDK_INT >= 33) {
                    context.registerReceiver(listener, filter, Context.RECEIVER_NOT_EXPORTED)
                } else {
                    @Suppress("DEPRECATION")
                    context.registerReceiver(listener, filter)
                }
                val started = wifi.startScan()
                if (!started) {
                    finish(false, "SCAN_THROTTLED_OR_UNAVAILABLE")
                } else {
                    timeout = Runnable { finish(false, "SCAN_TIMEOUT_USING_CACHED_RESULTS") }
                    handler.postDelayed(timeout!!, 20000L)
                }
            } catch (_: SecurityException) { finish(false, "SCAN_PERMISSION_REVOKED") }
              catch (_: RuntimeException) { finish(false, "SCAN_PLATFORM_FAILURE") }
        }
        return true
    }

    fun close() { handler.post { stopReceiver() } }

    private fun stopReceiver() {
        timeout?.let { handler.removeCallbacks(it) }
        timeout = null
        receiver?.let { try { context.unregisterReceiver(it) } catch (_: IllegalArgumentException) {} }
        receiver = null
        running.set(false)
    }
}
