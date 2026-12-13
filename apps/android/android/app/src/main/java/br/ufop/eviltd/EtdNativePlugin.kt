package br.ufop.eviltd

import android.Manifest
import android.content.Intent
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import android.net.Uri
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.time.Instant
import java.util.UUID
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(
    name = "EtdNative",
    permissions = [
        Permission(alias="location", strings=[Manifest.permission.ACCESS_FINE_LOCATION]),
        Permission(alias="nearby", strings=[Manifest.permission.NEARBY_WIFI_DEVICES])
    ]
)
class EtdNativePlugin: Plugin() {
    private var accountStore: LocalStore? = null
    private var boundAccount: String? = null
    private var nativeTrustUntil: Instant? = null
    private val store: LocalStore get() {
        if(boundAccount==null || nativeTrustUntil?.isAfter(Instant.now())!=true)
            throw IllegalStateException("AUTH_REQUIRED")
        return accountStore ?: throw IllegalStateException("AUTH_REQUIRED")
    }
    private val collector by lazy { WifiCollector(context.applicationContext) }
    private val model by lazy { FrozenModelRuntime(context.applicationContext) }
    private val running = AtomicBoolean(false)
    private val secrets by lazy { SecureSessionStore(context.applicationContext) }

    /** Verify the JWT with Supabase; offline reuse is bounded by a previously verified,
     * encrypted native trust record. A renderer cannot mint or extend native trust. */
    @PluginMethod fun bindIdentity(call:PluginCall) {
        bridge.execute {
            try {
                val account=UUID.fromString(call.getString("accountId") ?: "").toString()
                val requestedUntil=Instant.parse(call.getString("trustUntilUtc") ?: "")
                val now=Instant.now()
                if(!requestedUntil.isAfter(now) || requestedUntil.isAfter(now.plusSeconds(12*3600+60)))
                    throw IllegalArgumentException("AUTH_TRUST_INVALID")
                val token=call.getString("accessToken") ?: ""
                val project=call.getString("projectUrl") ?: ""
                val key=call.getString("publishableKey") ?: ""
                var verified=false
                var networkDenied=false
                if(token.isNotEmpty() && key.length>=16) {
                    try {
                        val base=URL(project)
                        if(base.protocol!="https" || !base.host.endsWith(".supabase.co") || base.port!=-1 ||
                            base.path !in listOf("", "/")) throw IllegalArgumentException("AUTH_HOST_INVALID")
                        val url=URL("${base.protocol}://${base.host}/auth/v1/user")
                        val request=url.openConnection() as HttpsURLConnection
                        try {
                            request.requestMethod="GET"
                            request.connectTimeout=5000;request.readTimeout=5000
                            request.setRequestProperty("Authorization","Bearer $token")
                            request.setRequestProperty("apikey",key)
                            request.setRequestProperty("Accept","application/json")
                            val status=request.responseCode
                            if(status==401 || status==403){networkDenied=true}
                            else if(status==200){
                                val result=JSONObject(request.inputStream.bufferedReader().use {it.readText()})
                                if(result.optString("id")!=account) throw IllegalArgumentException("AUTH_ACCOUNT_MISMATCH")
                                verified=true
                            }
                        }finally{request.disconnect()}
                    } catch(e:java.io.IOException) { /* Only a previously verified local session may continue. */ }
                }
                if(networkDenied) {secrets.remove("native:verified",true);throw IllegalArgumentException("AUTH_SESSION_EXPIRED")}
                val approvedUntil:Instant
                if(verified){
                    approvedUntil=now.plusSeconds(12*3600)
                    secrets.set("native:verified",JSONObject().apply {
                        put("account_id",account);put("trust_until",approvedUntil.toString())
                    }.toString(),true)
                } else {
                    val sealed=secrets.get("native:verified",true)
                        ?: throw IllegalStateException("AUTH_OFFLINE_NO_TRUST")
                    val previous=JSONObject(sealed)
                    approvedUntil=Instant.parse(previous.getString("trust_until"))
                    if(previous.getString("account_id")!=account || !approvedUntil.isAfter(now) ||
                        requestedUntil.isAfter(approvedUntil.plusSeconds(60)))
                        throw IllegalArgumentException("AUTH_OFFLINE_NO_TRUST")
                }
                if(boundAccount!=account){accountStore?.close();accountStore=LocalStore(context.applicationContext,account)}
                boundAccount=account;nativeTrustUntil=minOf(requestedUntil,approvedUntil)
                call.resolve()
            }catch(_:Exception){call.reject("Authentication verification required","AUTH_SESSION_EXPIRED")}
        }
    }
    @PluginMethod fun unbindIdentity(call:PluginCall) {
        accountStore?.close();accountStore=null;boundAccount=null;nativeTrustUntil=null
        call.resolve()
    }

    @PluginMethod fun secureGet(call: PluginCall) = secureOperation(call) {
        val value=secrets.get(call.getString("key") ?: "")
        JSObject().apply { put("value",value ?: JSONObject.NULL) }
    }
    @PluginMethod fun secureSet(call: PluginCall) = secureOperation(call) {
        secrets.set(call.getString("key") ?: "",call.getString("value") ?: throw IllegalArgumentException("value missing"))
        JSObject()
    }
    @PluginMethod fun secureDelete(call: PluginCall) = secureOperation(call) {
        secrets.remove(call.getString("key") ?: "");JSObject()
    }
    @PluginMethod fun secureClear(call: PluginCall) = secureOperation(call) {
        secrets.clear();JSObject()
    }
    private fun secureOperation(call: PluginCall, action: ()->JSObject) {
        try {call.resolve(action())} catch(e: Exception) {
            call.reject("Secure storage operation failed", "AUTH_STORAGE_UNAVAILABLE")
        }
    }
    @PluginMethod fun openAuthUrl(call:PluginCall) {
        try {
            val uri=Uri.parse(call.getString("url") ?: "")
            val host=uri.host ?: throw IllegalArgumentException()
            if(uri.scheme!="https" || uri.port!=-1 || uri.userInfo!=null ||
               !host.endsWith(".supabase.co") || !uri.path.orEmpty().startsWith("/auth/v1/authorize")) {
                throw IllegalArgumentException()
            }
            val intent=Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE)
            activity.startActivity(intent)
            call.resolve()
        } catch(e:Exception) {call.reject("Could not launch external auth browser","AUTH_BROWSER_UNAVAILABLE")}
    }


    private fun locationGranted() = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED
    private fun nearbyGranted() = Build.VERSION.SDK_INT<33 || context.checkSelfPermission(Manifest.permission.NEARBY_WIFI_DEVICES)==PackageManager.PERMISSION_GRANTED

    private fun locationEnabled(): Boolean {
        val service=context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        return if(Build.VERSION.SDK_INT>=28) service.isLocationEnabled
        else Settings.Secure.getInt(context.contentResolver,Settings.Secure.LOCATION_MODE,Settings.Secure.LOCATION_MODE_OFF) != Settings.Secure.LOCATION_MODE_OFF
    }

    @PluginMethod fun requestWifiPermissions(call: PluginCall) {
        if(!locationGranted()) requestPermissionForAlias("location",call,"afterPermissionLocation")
        else requestNearby(call)
    }
    @PermissionCallback fun afterPermissionLocation(call:PluginCall) {
        if(!locationGranted()) call.reject("Precise location denied","LOCATION_PERMISSION_DENIED")
        else requestNearby(call)
    }
    private fun requestNearby(call:PluginCall) {
        if(!nearbyGranted()) requestPermissionForAlias("nearby",call,"afterPermissionNearby")
        else call.resolve(permissionState())
    }
    @PermissionCallback fun afterPermissionNearby(call:PluginCall) {
        if(!nearbyGranted()) call.reject("Nearby Wi-Fi devices denied","NEARBY_WIFI_DENIED")
        else call.resolve(permissionState())
    }
    private fun permissionState()=JSObject().apply {
        put("fine_location_granted",locationGranted());put("nearby_wifi_granted",nearbyGranted())
    }

    @PluginMethod fun diagnostics(call:PluginCall) = background(call) {
        val state=model.state()
        JSObject().apply {
            put("sdk",Build.VERSION.SDK_INT)
            put("wifi_enabled",collector.wifiEnabled())
            put("location_enabled",locationEnabled())
            put("fine_location_granted",locationGranted())
            put("nearby_wifi_granted",nearbyGranted())
            put("native_database","SQLite local — v${store.readableDatabase.version}")
            put("last_scan_at_utc",store.lastScan() ?: JSONObject.NULL)
            put("inference_status",state.getString("status"))
            put("model_reason",state.getString("reason"))
        }
    }

    @PluginMethod fun scan(call:PluginCall) {
        if(boundAccount==null || nativeTrustUntil?.isAfter(Instant.now())!=true){call.reject("Session required","AUTH_SESSION_EXPIRED");return}
        if(!locationGranted()) requestPermissionForAlias("location",call,"afterScanLocation")
        else requireNearbyForScan(call)
    }
    @PermissionCallback fun afterScanLocation(call:PluginCall) {
        if(!locationGranted()) call.reject("Precise location required","LOCATION_PERMISSION_DENIED")
        else requireNearbyForScan(call)
    }
    private fun requireNearbyForScan(call:PluginCall) {
        if(!nearbyGranted()) requestPermissionForAlias("nearby",call,"afterScanNearby")
        else beginScan(call)
    }
    @PermissionCallback fun afterScanNearby(call:PluginCall) {
        if(!nearbyGranted()) call.reject("Nearby Wi-Fi permission required","NEARBY_WIFI_DENIED")
        else beginScan(call)
    }

    private fun beginScan(call:PluginCall) {
        if(!running.compareAndSet(false,true)) {call.reject("Scan already in progress","SCAN_IN_PROGRESS");return}
        val source=call.getString("source") ?: "MANUAL"
        if(source !in setOf("MANUAL","PERIODIC")) {running.set(false);call.reject("Invalid scan source","INVALID_SCAN_SOURCE");return}
        val scanId=UUID.randomUUID().toString()
        val started=Instant.now().toString()
        val startTime=SystemClock.elapsedRealtime()
        val cpuStart=android.os.Process.getElapsedCpuTime()
        fun fail(code:String){
            bridge.execute {
                try {
                    val scan=scanRecord(scanId,started,source,"FAILED",code,0,
                        SystemClock.elapsedRealtime()-startTime,false, listOf(code))
                    store.save(scan, emptyList(),emptyList())
                }catch(_:Exception){} finally {running.set(false);call.reject(code,code)}
            }
        }
        if(!collector.wifiEnabled()){fail("WIFI_DISABLED");return}
        if(!locationEnabled()){fail("LOCATION_DISABLED");return}
        val accepted=collector.start { capture ->
            bridge.execute {
                try {
                    if(capture.results.size>2000) error("EXCESSIVE_SCAN_RESULTS")
                    val now=Instant.now().toString()
                    val collectorDurationMs=(SystemClock.elapsedRealtime()-startTime).toDouble()
                    val normalizeStarted=SystemClock.elapsedRealtimeNanos()
                    val observations=capture.results.map{ WifiNormalizer.fromResult(scanId,now,it,capture.updated) }
                        .distinctBy{Pair(it.bssid,it.frequencyMhz)}
                    val normalizationMs=(SystemClock.elapsedRealtimeNanos()-normalizeStarted)/1_000_000.0
                    val cached=observations.any{it.cached} || !capture.updated
                    val notes=listOfNotNull(capture.code)
                    val completed=capture.code==null || observations.isNotEmpty()
                    val scan=scanRecord(scanId,started,source,
                        if(completed)"COMPLETED" else "FAILED",capture.code,observations.size,
                        SystemClock.elapsedRealtime()-startTime,cached,notes)
                    val analysisStarted=SystemClock.elapsedRealtimeNanos()
                    val analyses=model.analyze(observations)
                    val pipelineMs=(SystemClock.elapsedRealtimeNanos()-analysisStarted)/1_000_000.0
                    val persistStarted=SystemClock.elapsedRealtimeNanos()
                    store.save(scan,observations,analyses,JSObject().apply {
                        put("scan_duration_ms",collectorDurationMs)
                        put("normalization_ms",normalizationMs)
                        put("analysis_pipeline_ms",pipelineMs)
                    })
                    val persistenceMs=(SystemClock.elapsedRealtimeNanos()-persistStarted)/1_000_000.0
                    val elapsedMs=(SystemClock.elapsedRealtime()-startTime).toDouble()
                    val cpuMs=(android.os.Process.getElapsedCpuTime()-cpuStart).toDouble()
                    val pssBytes=android.os.Debug.getPss()*1024L
                    runCatching{store.finishPerformance(scanId,persistenceMs,elapsedMs,cpuMs,pssBytes)}
                    call.resolve(JSObject().apply{
                        put("scan",scan)
                        put("observations",JSArray(observations.map{it.toJs()}))
                        put("analyses",JSArray(analyses))
                    })
                }catch(_:Exception){call.reject("Failed to persist scan","DATABASE_ERROR")}
                finally{running.set(false)}
            }
        }
        if(!accepted){running.set(false);call.reject("Scan already in progress","SCAN_IN_PROGRESS")}
    }

    private fun scanRecord(id:String,requested:String,source:String,status:String,error:String?,count:Int,duration:Long,cached:Boolean,notes:List<String>):JSObject = JSObject().apply {
        put("scan_id",id);put("platform","ANDROID");put("interface_id","android:wifi")
        put("requested_at_utc",requested);put("finished_at_utc",Instant.now().toString())
        put("status",status);put("source",source);put("error_code",error ?: JSONObject.NULL)
        put("duration_ms",duration);put("total_observations",count)
        put("cached_results",cached);put("collector_notes",JSArray(notes))
    }

    private fun background(call:PluginCall, task:()->JSObject) {
        bridge.execute {
            try { call.resolve(task()) }
            catch(e:Exception){
                if(e is IllegalStateException && e.message=="AUTH_REQUIRED")
                    call.reject("Local session unavailable","AUTH_SESSION_EXPIRED")
                else call.reject("Local database unavailable","DATABASE_ERROR")
            }
        }
    }

    @PluginMethod fun dashboard(call:PluginCall) = background(call){store.dashboard()}
    @PluginMethod fun performance(call:PluginCall) = background(call){
        store.performance(call.getInt("limit",20) ?: 20, call.getInt("offset",0) ?: 0)
    }
    @PluginMethod fun listScans(call:PluginCall) = background(call){store.listScans(call.getInt("limit",50) ?: 50,call.getInt("offset",0) ?: 0)}
    @PluginMethod fun listObservations(call:PluginCall) = background(call){store.observations(call.getInt("limit",50) ?: 50,call.getInt("offset",0) ?: 0,call.getString("query") ?: "")}
    @PluginMethod fun listAnalyses(call:PluginCall) = background(call){store.analyses(call.getInt("limit",50) ?: 50,call.getInt("offset",0) ?: 0)}
    @PluginMethod fun getScan(call:PluginCall) {
        val id=call.getString("scanId")
        if(id.isNullOrBlank() || runCatching{UUID.fromString(id)}.isFailure){call.reject("Invalid ID","INVALID_SCAN_ID");return}
        bridge.execute {
            try {val scan=store.scanDetail(id)
                if(scan==null) call.reject("Not found","RECORD_NOT_FOUND") else call.resolve(scan)
            }catch(_:Exception){call.reject("Database error","DATABASE_ERROR")}
        }
    }
    @PluginMethod fun modelState(call:PluginCall) = background(call){model.state()}
    @PluginMethod fun getSettings(call:PluginCall) = background(call){store.preferences()}
    @PluginMethod fun setSettings(call:PluginCall) {
        val seconds=call.getInt("interval_seconds")
        val periodic=call.getBoolean("periodic_enabled")
        val mask=call.getBoolean("mask_bssid")
        val days=call.getInt("manual_retention_days")
        if(seconds==null || seconds !in 300..3600 || periodic==null || mask==null || days==null || days !in 1..3650){
            call.reject("Invalid preferences","INVALID_PREFERENCES");return
        }
        background(call){store.savePreferences(periodic,seconds,mask,days)}
    }
    @PluginMethod fun purgeHistory(call:PluginCall) {
        if(call.getBoolean("confirmed")!=true){call.reject("Explicit confirmation required","CONFIRMATION_REQUIRED");return}
        if(running.get()){call.reject("Wait until scan ends","SCAN_IN_PROGRESS");return}
        val days=call.getInt("days")
        if(days==null || days !in 1..3650){call.reject("Invalid retention period","RETENTION_DAYS_OUT_OF_RANGE");return}
        background(call){JSObject().apply{put("deleted_scans",store.purgeOldHistory(days))}}
    }
    @PluginMethod fun clearHistory(call:PluginCall) {
        if(call.getBoolean("confirmed")!=true){call.reject("Explicit confirmation required","CONFIRMATION_REQUIRED");return}
        if(running.get()){call.reject("Wait until scan ends","SCAN_IN_PROGRESS");return}
        background(call){JSObject().apply{put("deleted_scans",store.clearHistory())}}
    }
    override fun handleOnDestroy() {
        collector.close()
        accountStore?.close()
        super.handleOnDestroy()
    }
}
