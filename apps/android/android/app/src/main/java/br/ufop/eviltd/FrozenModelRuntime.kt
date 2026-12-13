package br.ufop.eviltd

import android.content.Context
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.time.Instant
import java.util.UUID
import android.os.SystemClock
import kotlin.math.abs
import kotlin.math.max

/** Never trains or downloads anything. Only loads a vetted, bundled frozen model. */
internal class FrozenModelRuntime(private val context: Context) {
    private var initialized = false
    private var available = false
    private var reason = "MODEL_RELEASE_MISSING"
    private var manifest: JSONObject? = null
    private var session: OrtSession? = null
    private val env by lazy { OrtEnvironment.getEnvironment() }

    @Synchronized private fun initialize() {
        if(initialized) return
        initialized=true
        try {
            val manifestBytes = readAsset("model_release/mobile-release.json", 2_000_000)
            val metadata = JSONObject(manifestBytes.toString(Charsets.UTF_8))
            val modelBytes = readAsset("model_release/model.onnx", 50_000_000)
            val parityBytes = readAsset("model_release/desktop-parity.json", 2_000_000)
            if (metadata.optString("parity_status") != "DESKTOP_ONNX_REFERENCE_MATCHED") error("PARITY_NOT_VALIDATED")
            if(metadata.getString("model_sha256") != digest(modelBytes)) error("MODEL_SHA256_MISMATCH")
            if(metadata.getString("parity_sha256") != digest(parityBytes)) error("PARITY_SHA256_MISMATCH")
            val ordered=metadata.getJSONArray("feature_order")
            if(ordered.length() !in 2..5) error("INVALID_FEATURE_COUNT")
            val supported=setOf("rssi_dbm","channel","frequency_mhz","same_ssid_ap_count","same_ssid_security_variants")
            val names=List(ordered.length()){ordered.getString(it)}
            if(names.toSet().size != names.size || names.any{it !in supported}) error("INVALID_FEATURE_SCHEMA")
            val schema=metadata.getString("feature_schema_version")
            if(!schema.startsWith("1.0.0/") || !metadata.getString("model_id").startsWith("etd2-")) error("INCOMPATIBLE_SCIENTIFIC_SCHEMA")
            val parts=schema.split("/")
            if(parts.size!=3) error("INVALID_SCIENTIFIC_PROFILE")
            val profiles=mapOf(
                "radio_core_v1" to listOf("rssi_dbm","channel"),
                "radio_frequency_v1" to listOf("rssi_dbm","channel","frequency_mhz"),
                "contextual_v1" to listOf("rssi_dbm","channel","frequency_mhz","same_ssid_ap_count","same_ssid_security_variants")
            )
            val full=profiles[parts[1]] ?: error("UNKNOWN_SCIENTIFIC_PROFILE")
            val expected=if(parts[2]=="full") full else if(parts[2].startsWith("without_"))
                full.filterNot{it==parts[2].removePrefix("without_")} else emptyList()
            if(expected.size!=names.size || expected!=names || expected.size<2) error("SCIENTIFIC_FEATURE_ORDER_MISMATCH")
            val means=metadata.getJSONArray("scaler_mean")
            val scales=metadata.getJSONArray("scaler_scale")
            if(means.length()!=names.size || scales.length()!=names.size) error("SCALER_SIZE_MISMATCH")
            for(i in names.indices){
                if(!means.getDouble(i).isFinite() || !scales.getDouble(i).isFinite() || scales.getDouble(i)<=0.0) error("INVALID_SCALER")
            }
            if(!metadata.getDouble("threshold").isFinite() || metadata.getDouble("score_sign") !in setOf(-1.0, 1.0)) error("INVALID_SCORE_CONFIGURATION")
            if(metadata.getString("comparison_operator") != ">") error("THRESHOLD_OPERATOR_MISMATCH")
            val proof=JSONObject(parityBytes.toString(Charsets.UTF_8))
            if(proof.getString("source_model_manifest_sha256") != metadata.getString("source_model_manifest_sha256")) error("SCIENTIFIC_RELEASE_MISMATCH")
            if(proof.getString("model_version") != metadata.getString("model_version")) error("PARITY_VERSION_MISMATCH")
            if(proof.getJSONArray("feature_order").toString()!=ordered.toString()) error("PARITY_FEATURE_ORDER_MISMATCH")
            val vectors=proof.getJSONArray("vectors")
            if(vectors.length()<5 || vectors.length()>1000) error("PARITY_VECTOR_COUNT_INVALID")
            val absTol=proof.getDouble("absolute_tolerance")
            val relTol=proof.getDouble("relative_tolerance")
            if(absTol<=0.0 || absTol>1e-4 || relTol<=0.0 || relTol>1e-3) error("INVALID_PARITY_TOLERANCES")
            val opts=OrtSession.SessionOptions().apply{setIntraOpNumThreads(1)}
            val created=env.createSession(modelBytes,opts)
            try {
                if(!created.inputNames.contains(metadata.getString("input_name")) || !created.outputNames.contains(metadata.getString("output_name"))) error("ONNX_INPUT_OR_OUTPUT_MISSING")
                for(i in 0 until vectors.length()) {
                    val entry=vectors.getJSONObject(i)
                    val raw=entry.getJSONArray("features")
                    if(raw.length()!=names.size) error("PARITY_VECTOR_SIZE_MISMATCH")
                    val values=DoubleArray(names.size){idx->raw.getDouble(idx)}
                    val expected=entry.getDouble("desktop_score")
                    val actual=score(created,metadata,values)
                    if(!expected.isFinite() || abs(actual-expected)>absTol+relTol*max(abs(expected),abs(actual))) error("ANDROID_DESKTOP_PARITY_MISMATCH")
                }
                session=created
                manifest=metadata
                available=true
                reason="PARITY_SELF_CHECK_PASSED"
            } finally {if(!available) created.close()}
        } catch(ex: Exception) {
            available=false
            reason=when(ex){
                is java.io.FileNotFoundException -> "MODEL_RELEASE_MISSING"
                else -> ex.message?.take(80) ?: "MODEL_INITIALIZATION_FAILED"
            }
        }
    }

    private fun readAsset(name:String, cap:Int):ByteArray {
        context.assets.open(name).use{ input ->
            val output=ByteArrayOutputStream()
            val chunk=ByteArray(16*1024)
            while(true){
                val n=input.read(chunk)
                if(n<0) break
                if(output.size()+n>cap) error("MODEL_ASSET_TOO_LARGE")
                output.write(chunk,0,n)
            }
            return output.toByteArray()
        }
    }
    private fun digest(bytes:ByteArray):String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it.toInt() and 0xff)}

    @Synchronized fun state():JSObject {
        initialize()
        return JSObject().apply {
            put("status", if(available) "IMPLEMENTADO_NAO_VALIDADO" else "INFERENCE_NOT_VALIDATED")
            put("reason",reason)
            put("model_id",manifest?.optString("model_id") ?: JSONObject.NULL)
            put("model_version",manifest?.optString("model_version") ?: JSONObject.NULL)
            put("feature_schema_version",manifest?.optString("feature_schema_version") ?: JSONObject.NULL)
        }
    }

    private fun score(s:OrtSession,meta:JSONObject,values:DoubleArray):Double {
        val means=meta.getJSONArray("scaler_mean")
        val scales=meta.getJSONArray("scaler_scale")
        val scaled=FloatArray(values.size){i->
            val v=(values[i]-means.getDouble(i))/scales.getDouble(i)
            if(!v.isFinite()) error("NONFINITE_PREPROCESSING")
            v.toFloat()
        }
        OnnxTensor.createTensor(env, arrayOf(scaled)).use { tensor ->
            s.run(mapOf(meta.getString("input_name") to tensor), setOf(meta.getString("output_name"))).use { result ->
                val output=result.get(meta.getString("output_name")).orElseThrow{IllegalStateException("MISSING_ONNX_OUTPUT")}.value
                val raw=when(output){
                    is FloatArray -> output.singleOrNull()?.toDouble()
                    is DoubleArray -> output.singleOrNull()
                    is Array<*> -> when(val row=output.singleOrNull()) {
                        is FloatArray -> row.singleOrNull()?.toDouble()
                        is DoubleArray -> row.singleOrNull()
                        else -> null
                    }
                    else -> null
                } ?: error("INCOMPATIBLE_ONNX_OUTPUT_SHAPE")
                val score=raw * meta.getDouble("score_sign")
                if(!score.isFinite()) error("NONFINITE_SCORE")
                return score
            }
        }
    }

    private fun features(observation:WifiObservation,snapshot:List<WifiObservation>,names:List<String>): Pair<DoubleArray?,String?> {
        if(observation.cached) return null to "STALE_SCAN_RESULTS"
        if(names.any{it=="same_ssid_ap_count" || it=="same_ssid_security_variants"} && snapshot.any{it.cached})
            return null to "ATOMIC_SCAN_FRESHNESS_NOT_VERIFIED"
        val values=DoubleArray(names.size)
        for((i,name) in names.withIndex()) {
            val v:Double?=when(name){
                "rssi_dbm"->observation.signalDbm?.toDouble()
                "channel"->observation.channel?.toDouble()
                "frequency_mhz"->observation.frequencyMhz?.toDouble()
                "same_ssid_ap_count"->if(observation.ssid!=null && observation.bssid!=null && snapshot.all{it.ssid!=null&&it.bssid!=null})
                    snapshot.filter{it.ssid==observation.ssid}.mapNotNull{it.bssid}.distinct().size.toDouble() else null
                "same_ssid_security_variants"->if(observation.ssid!=null && observation.security!=null && snapshot.filter{it.ssid==observation.ssid}.all{it.security!=null})
                    snapshot.filter{it.ssid==observation.ssid}.mapNotNull{it.security}.distinct().size.toDouble() else null
                else->null
            }
            if(v==null || !v.isFinite()) return null to "MISSING_REQUIRED_FEATURE:$name"
            values[i]=v
        }
        return values to null
    }

    @Synchronized fun analyze(snapshot:List<WifiObservation>):List<JSObject>{
        initialize()
        return snapshot.map{observation ->
            val started=SystemClock.elapsedRealtimeNanos()
            var code=reason
            var values=JSObject()
            var resultScore:Double?=null
            var threshold:Double?=null
            var status="CONTEXTO_INSUFICIENTE"
            var eligibility="INSUFFICIENT_CONTEXT"
            val meta=manifest
            if(available && meta!=null && session!=null){
                val names=meta.getJSONArray("feature_order").let{arr->List(arr.length()){arr.getString(it)}}
                val (features,missing)=features(observation,snapshot,names)
                if(features==null) {code=missing ?: "INSUFFICIENT_CONTEXT";eligibility="MISSING_REQUIRED_FEATURE"}
                else try{
                    features.forEachIndexed{i,v->values.put(names[i],v)}
                    resultScore=score(session!!,meta,features)
                    threshold=meta.getDouble("threshold")
                    status=if(resultScore!!>threshold) "SUSPEITA" else "SEM_ANOMALIA"
                    eligibility="ELIGIBLE"
                    code="ANOMALY_SCORE_NOT_ATTACK_PROOF"
                }catch(_:Exception){code="INFERENCE_RUNTIME_ERROR";status="ERRO";eligibility="COLLECTION_ERROR"}
            }
            JSObject().apply{
                put("analysis_id",UUID.randomUUID().toString())
                put("observation_id",observation.observationId)
                put("reference_id",JSONObject.NULL)
                put("analyzed_at_utc",Instant.now().toString())
                put("origin","LIVE_SCAN")
                put("status",status)
                put("eligibility",eligibility)
                put("anomaly_score",resultScore ?: JSONObject.NULL)
                put("threshold",threshold ?: JSONObject.NULL)
                put("model_id",(if(available)meta?.optString("model_id") else null) ?: JSONObject.NULL)
                put("model_version",(if(available)meta?.optString("model_version") else null) ?: JSONObject.NULL)
                put("artifact_sha256",(if(available)meta?.optString("model_sha256") else null) ?: JSONObject.NULL)
                put("feature_values",values)
                put("evidence_codes",JSArray(listOf(code)))
                put("explanation",when(status){
                    "SEM_ANOMALIA"->"Sem desvio estatístico neste modelo e nesta referência; isso não confirma legitimidade."
                    "SUSPEITA"->"Desvio estatístico do comportamento esperado; não comprova ataque Evil Twin."
                    "ERRO"->"Falha durante inferência local."
                    else->"Sem análise de ML: $code"
                })
                put("processing_ms", if(eligibility=="ELIGIBLE") (SystemClock.elapsedRealtimeNanos()-started)/1_000_000.0 else JSONObject.NULL)
            }
        }
    }
}
