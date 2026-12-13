package br.ufop.eviltd

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.time.Instant

/** Private, device-local SQLite. No desktop HTTP service or remote database is required. */
internal class LocalStore(ctx: Context, accountId: String = "legacy") : SQLiteOpenHelper(ctx, "evil_twin_${accountId}.db", null, 3) {
    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE scans (
           scan_id TEXT PRIMARY KEY, requested_at_utc TEXT NOT NULL,
           finished_at_utc TEXT, platform TEXT NOT NULL CHECK(platform='ANDROID'),
           interface_id TEXT NOT NULL, status TEXT NOT NULL,
           source TEXT NOT NULL, error_code TEXT, duration_ms INTEGER,
           cached_results INTEGER NOT NULL DEFAULT 0,
           collector_notes_json TEXT NOT NULL DEFAULT '[]', observation_count INTEGER NOT NULL DEFAULT 0
        )""")
        db.execSQL("""CREATE TABLE observations (
           observation_id TEXT PRIMARY KEY, scan_id TEXT NOT NULL REFERENCES scans(scan_id) ON DELETE CASCADE,
           captured_at_utc TEXT NOT NULL, ssid TEXT, bssid TEXT,
           signal_dbm INTEGER, channel INTEGER, frequency_mhz INTEGER,
           security_protocol TEXT, is_cached INTEGER NOT NULL,
           canonical_json TEXT NOT NULL
        )""")
        db.execSQL("""CREATE TABLE analyses (
           analysis_id TEXT PRIMARY KEY,
           observation_id TEXT NOT NULL REFERENCES observations(observation_id) ON DELETE CASCADE,
           status TEXT NOT NULL, analyzed_at_utc TEXT NOT NULL,
           model_id TEXT, model_version TEXT, result_json TEXT NOT NULL
        )""")
        db.execSQL("CREATE INDEX idx_observations_scan_time ON observations(scan_id,captured_at_utc DESC)")
        db.execSQL("CREATE INDEX idx_observations_ssid ON observations(ssid)")
        db.execSQL("CREATE INDEX idx_analyses_created ON analyses(analyzed_at_utc DESC)")
        db.execSQL("CREATE INDEX idx_scans_started ON scans(requested_at_utc DESC)")
        createPerformanceSchema(db)
        db.execSQL("""CREATE TABLE preferences (
            id INTEGER PRIMARY KEY CHECK(id=1),
            periodic_enabled INTEGER NOT NULL DEFAULT 0,
            interval_seconds INTEGER NOT NULL DEFAULT 300,
            mask_bssid INTEGER NOT NULL DEFAULT 1,
            manual_retention_days INTEGER NOT NULL DEFAULT 90,
            updated_at_utc TEXT NOT NULL
        )""")
        val cv = ContentValues().apply {
            put("id", 1); put("periodic_enabled", 0);put("interval_seconds", 300)
            put("mask_bssid", 1);put("manual_retention_days", 90)
            put("updated_at_utc", Instant.now().toString())
        }
        db.insertOrThrow("preferences", null, cv)
    }

    private fun createPerformanceSchema(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE scan_performance (
          scan_id TEXT PRIMARY KEY REFERENCES scans(scan_id) ON DELETE CASCADE,
          scan_duration_ms REAL, normalization_ms REAL, analysis_pipeline_ms REAL, persistence_ms REAL,
          end_to_end_ms REAL, process_cpu_delta_ms REAL, memory_pss_bytes INTEGER,
          observation_count INTEGER NOT NULL DEFAULT 0
        )""")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion > newVersion || oldVersion < 1) throw IllegalStateException("UNSUPPORTED_DATABASE_MIGRATION")
        if (oldVersion < 2) createPerformanceSchema(db)
        if (oldVersion < 3) db.execSQL("ALTER TABLE preferences ADD COLUMN manual_retention_days INTEGER NOT NULL DEFAULT 90")
    }

    fun save(scan: JSObject, observations: List<WifiObservation>, detections: List<JSObject>, performance: JSObject? = null) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.insertOrThrow("scans", null, ContentValues().apply {
                put("scan_id", scan.getString("scan_id"))
                put("requested_at_utc", scan.getString("requested_at_utc"))
                put("finished_at_utc", scan.optString("finished_at_utc"))
                put("platform", "ANDROID")
                put("interface_id", "android:wifi")
                put("status", scan.getString("status"))
                put("source", scan.getString("source"))
                put("error_code", scan.optString("error_code").takeUnless { it.isEmpty() || it == "null" })
                put("duration_ms", scan.optLong("duration_ms"))
                put("cached_results", if (scan.getBoolean("cached_results")) 1 else 0)
                put("collector_notes_json", scan.optJSONArray("collector_notes")?.toString() ?: "[]")
                put("observation_count", observations.size)
            })
            for (observation in observations) {
                val payload = observation.toJs()
                db.insertOrThrow("observations", null, ContentValues().apply {
                    put("observation_id", observation.observationId)
                    put("scan_id", observation.scanId)
                    put("captured_at_utc", observation.capturedAtUtc)
                    put("ssid", observation.ssid)
                    put("bssid", observation.bssid)
                    put("signal_dbm", observation.signalDbm)
                    put("channel", observation.channel)
                    put("frequency_mhz", observation.frequencyMhz)
                    put("security_protocol", observation.security)
                    put("is_cached", if (observation.cached) 1 else 0)
                    put("canonical_json", payload.toString())
                })
            }
            for (analysis in detections) {
                db.insertOrThrow("analyses", null, ContentValues().apply {
                    put("analysis_id", analysis.getString("analysis_id"))
                    put("observation_id", analysis.getString("observation_id"))
                    put("status", analysis.getString("status"))
                    put("analyzed_at_utc", analysis.getString("analyzed_at_utc"))
                    put("model_id", analysis.optString("model_id").takeUnless{it.isEmpty()||it=="null"})
                    put("model_version", analysis.optString("model_version").takeUnless{it.isEmpty()||it=="null"})
                    put("result_json", analysis.toString())
                })
            }
            if(performance != null) {
                db.insertOrThrow("scan_performance",null,ContentValues().apply {
                    put("scan_id",scan.getString("scan_id"))
                    if(performance.has("scan_duration_ms")) put("scan_duration_ms",performance.getDouble("scan_duration_ms"))
                    if(performance.has("normalization_ms")) put("normalization_ms",performance.getDouble("normalization_ms"))
                    if(performance.has("analysis_pipeline_ms")) put("analysis_pipeline_ms",performance.getDouble("analysis_pipeline_ms"))
                    put("observation_count",observations.size)
                })
            }
            db.setTransactionSuccessful()
        } finally {db.endTransaction()}
    }

    fun finishPerformance(scanId:String, persistenceMs:Double, elapsedMs:Double, cpuMs:Double, pssBytes:Long) {
        writableDatabase.update("scan_performance",ContentValues().apply {
            put("persistence_ms",persistenceMs)
            put("end_to_end_ms",elapsedMs)
            put("process_cpu_delta_ms",cpuMs)
            put("memory_pss_bytes",pssBytes)
        },"scan_id=?",arrayOf(scanId))
    }

    fun performance(limit:Int,offset:Int):JSObject {
        val rows=JSArray()
        readableDatabase.rawQuery("""SELECT p.scan_id,s.requested_at_utc,p.normalization_ms,
            p.analysis_pipeline_ms,p.persistence_ms,p.end_to_end_ms,p.process_cpu_delta_ms,
            p.memory_pss_bytes,p.observation_count,p.scan_duration_ms FROM scan_performance p
            JOIN scans s ON s.scan_id=p.scan_id ORDER BY s.requested_at_utc DESC
            LIMIT ? OFFSET ?""",arrayOf(capped(limit).toString(),start(offset).toString())).use {c ->
            while(c.moveToNext()) rows.put(JSObject().apply {
                put("scan_id",c.getString(0));put("requested_at_utc",c.getString(1))
                fun num(i:Int):Any=if(c.isNull(i)) JSONObject.NULL else c.getDouble(i)
                put("normalization_ms",num(2));put("analysis_pipeline_ms",num(3))
                put("persistence_ms",num(4));put("end_to_end_ms",num(5))
                put("process_cpu_delta_ms",num(6))
                put("memory_pss_bytes",if(c.isNull(7)) JSONObject.NULL else c.getLong(7))
                put("observation_count",c.getInt(8));put("scan_duration_ms",num(9))
            })
        }
        return JSObject().apply {put("items",rows);put("total",count("SELECT COUNT(*) FROM scan_performance"));
            put("limit",capped(limit));put("offset",start(offset))}
    }

    private fun count(sql: String, args: Array<String> = emptyArray()): Int {
        readableDatabase.rawQuery(sql, args).use { return if (it.moveToFirst()) it.getInt(0) else 0 }
    }
    private fun Cursor.stringOrNull(i: Int): String? = if (isNull(i)) null else getString(i)
    private fun capped(limit: Int) = limit.coerceIn(1, 100)
    private fun start(offset: Int) = offset.coerceAtLeast(0)

    fun dashboard(): JSObject = JSObject().apply {
        put("scan_count", count("SELECT COUNT(*) FROM scans"))
        put("observation_count", count("SELECT COUNT(*) FROM observations"))
        put("suspicion_count", count("SELECT COUNT(*) FROM analyses WHERE status='SUSPEITA'"))
        put("inconclusive_count", count("SELECT COUNT(*) FROM analyses WHERE status='CONTEXTO_INSUFICIENTE'"))
        put("last_scan_at_utc", lastScan() ?: JSONObject.NULL)
    }

    fun lastScan(): String? {
        readableDatabase.rawQuery("SELECT requested_at_utc FROM scans ORDER BY requested_at_utc DESC LIMIT 1",null).use {
            return if (it.moveToFirst()) it.getString(0) else null
        }
    }

    private fun scanObject(c: Cursor) = JSObject().apply {
        put("scan_id", c.getString(0))
        put("requested_at_utc", c.getString(1))
        put("finished_at_utc", c.stringOrNull(2) ?: JSONObject.NULL)
        put("platform", "ANDROID")
        put("interface_id", "android:wifi")
        put("status", c.getString(3))
        put("source", c.getString(4))
        put("error_code", c.stringOrNull(5) ?: JSONObject.NULL)
        put("duration_ms", if (c.isNull(6)) JSONObject.NULL else c.getLong(6))
        put("cached_results", c.getInt(7)==1)
        put("collector_notes", JSArray(c.getString(8)))
        put("total_observations", c.getInt(9))
    }

    fun listScans(limit: Int, offset: Int): JSObject {
        val rows = JSArray()
        readableDatabase.rawQuery("""SELECT scan_id,requested_at_utc,finished_at_utc,status,source,error_code,
          duration_ms,cached_results,collector_notes_json,observation_count FROM scans
          ORDER BY requested_at_utc DESC LIMIT ? OFFSET ?""", arrayOf(capped(limit).toString(), start(offset).toString())).use {
            while(it.moveToNext()) rows.put(scanObject(it))
        }
        return JSObject().apply {put("items",rows);put("total",count("SELECT COUNT(*) FROM scans"));put("limit",capped(limit));put("offset",start(offset))}
    }

    private fun observationsFor(scanId: String?, limit: Int, offset: Int, query: String): JSObject {
        val args = mutableListOf<String>()
        val clauses = mutableListOf<String>()
        if (scanId != null) {clauses.add("scan_id=?");args.add(scanId)}
        if (query.isNotBlank()) {
            clauses.add("(ssid LIKE ? OR bssid LIKE ?)")
            val q = "%${query.take(120)}%"
            args.add(q);args.add(q)
        }
        val where=if(clauses.isEmpty()) "" else " WHERE "+clauses.joinToString(" AND ")
        val total=count("SELECT COUNT(*) FROM observations$where", args.toTypedArray())
        val rows=JSArray()
        readableDatabase.rawQuery("SELECT canonical_json FROM observations$where ORDER BY captured_at_utc DESC, observation_id LIMIT ? OFFSET ?",
            (args + capped(limit).toString() + start(offset).toString()).toTypedArray()).use { c->
            while(c.moveToNext()) rows.put(JSObject(c.getString(0)))
        }
        return JSObject().apply {put("items",rows);put("total",total);put("limit",capped(limit));put("offset",start(offset))}
    }

    fun observations(limit: Int, offset: Int, query: String) = observationsFor(null,limit,offset,query)

    fun analyses(limit: Int, offset: Int): JSObject {
        val rows=JSArray()
        readableDatabase.rawQuery("SELECT result_json FROM analyses ORDER BY analyzed_at_utc DESC, analysis_id LIMIT ? OFFSET ?",
            arrayOf(capped(limit).toString(), start(offset).toString())).use{ c ->
            while(c.moveToNext()) rows.put(JSObject(c.getString(0)))
        }
        return JSObject().apply {put("items",rows);put("total",count("SELECT COUNT(*) FROM analyses"));put("limit",capped(limit));put("offset",start(offset))}
    }

    fun scanDetail(scanId: String): JSObject? {
        val scan=readableDatabase.rawQuery("""SELECT scan_id,requested_at_utc,finished_at_utc,status,source,error_code,
              duration_ms,cached_results,collector_notes_json,observation_count FROM scans WHERE scan_id=?""",arrayOf(scanId)).use{
            if(it.moveToFirst()) scanObject(it) else null
        } ?: return null
        val observations=observationsFor(scanId,100,0,"").getJSONArray("items")
        val results=JSArray()
        readableDatabase.rawQuery("SELECT result_json FROM analyses WHERE observation_id IN (SELECT observation_id FROM observations WHERE scan_id=?) ORDER BY analyzed_at_utc DESC LIMIT 100",arrayOf(scanId)).use{
            while(it.moveToNext()) results.put(JSObject(it.getString(0)))
        }
        return JSObject().apply {put("scan",scan);put("observations",observations);put("analyses",results)}
    }

    fun preferences(): JSObject {
        readableDatabase.rawQuery("SELECT periodic_enabled, interval_seconds, mask_bssid, manual_retention_days FROM preferences WHERE id=1", null).use {
            if (!it.moveToFirst()) throw IllegalStateException("PREFERENCES_NOT_INITIALIZED")
            return JSObject().apply {
                put("periodic_enabled", it.getInt(0)==1)
                put("interval_seconds", it.getInt(1))
                put("mask_bssid", it.getInt(2)==1)
                put("manual_retention_days", it.getInt(3))
            }
        }
    }
    fun savePreferences(periodic: Boolean, seconds: Int, mask: Boolean, retentionDays:Int): JSObject {
        require(seconds in 300..3600) {"PERIODIC_INTERVAL_OUT_OF_RANGE"}
        require(retentionDays in 1..3650) {"RETENTION_DAYS_OUT_OF_RANGE"}
        val count=writableDatabase.update("preferences", ContentValues().apply {
            put("periodic_enabled", if(periodic)1 else 0)
            put("interval_seconds", seconds)
            put("mask_bssid", if(mask)1 else 0)
            put("manual_retention_days", retentionDays)
            put("updated_at_utc", Instant.now().toString())
        },"id=1",null)
        check(count==1) {"PREFERENCES_NOT_INITIALIZED"}
        return preferences()
    }

    fun purgeOldHistory(days: Int): Int {
        require(days in 1..3650) {"RETENTION_DAYS_OUT_OF_RANGE"}
        val threshold = Instant.now().minusSeconds(days.toLong()*24L*3600L).toString()
        val db=writableDatabase
        db.beginTransaction()
        return try {
            // Never delete pending/running scans or alter approved references/models.
            val arguments=arrayOf(threshold,"COMPLETED","FAILED","CANCELLED")
            val candidates=count("SELECT COUNT(*) FROM scans WHERE requested_at_utc < ? AND status IN (?,?,?)",arguments)
            db.delete("scans","requested_at_utc < ? AND status IN (?,?,?)",arguments)
            db.setTransactionSuccessful()
            candidates
        }finally{db.endTransaction()}
    }

    fun clearHistory(): Int {
        val db=writableDatabase
        db.beginTransaction()
        return try {
            val total = count("SELECT COUNT(*) FROM scans")
            db.delete("scans",null,null)
            db.setTransactionSuccessful()
            total
        } finally {db.endTransaction()}
    }
}
