package br.ufop.eviltd

import android.content.ContentValues
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.util.UUID

/** Prepared for phase 15 on a real Android device / emulator. */
@RunWith(AndroidJUnit4::class)
class LocalStoreRetentionInstrumentationTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val accountId = UUID.randomUUID().toString()
    private val databaseName = "evil_twin_${accountId}.db"

    @After fun removePrivateFixture() { context.deleteDatabase(databaseName) }

    @Test fun purgeDeletesOnlyOldFinishedScans() {
        val store = LocalStore(context, accountId)
        val db = store.writableDatabase
        fun add(status: String, created: Instant): String {
            val id = UUID.randomUUID().toString()
            db.insertOrThrow("scans",null,ContentValues().apply {
                put("scan_id",id);put("requested_at_utc",created.toString())
                put("platform","ANDROID");put("interface_id","android:wifi")
                put("status",status);put("source","MANUAL")
            })
            return id
        }
        val past = Instant.now().minusSeconds(200L*24*3600)
        add("COMPLETED",past)
        add("RUNNING",past)
        add("COMPLETED",Instant.now())
        assertEquals(1,store.purgeOldHistory(90))
        assertEquals(2,store.dashboard().getInt("scan_count"))
        store.close()
    }
}
