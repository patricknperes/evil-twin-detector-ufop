package br.ufop.eviltd

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LocalStoreInstrumentationTest {
    @Test fun mobileStorageStartsEmptyAndPersistsPreferences() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val accountId=java.util.UUID.randomUUID().toString()
        val file=ctx.getDatabasePath("evil_twin_${accountId}.db")
        val store=LocalStore(ctx,accountId)
        try {
            val current=store.preferences()
            assertTrue(current.getInt("interval_seconds")>=300)
            store.savePreferences(false, 600, true, 90)
            assertEquals(600,store.preferences().getInt("interval_seconds"))
            assertTrue(file.exists())
        } finally {store.close();ctx.deleteDatabase(file.name)}
    }
}
