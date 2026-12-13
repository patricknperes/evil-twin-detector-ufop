package br.ufop.eviltd

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Prepared for the final device-testing phase. */
@RunWith(AndroidJUnit4::class)
class SecureSessionStoreInstrumentationTest {
    @Test fun encryptionRoundTripAndDelete() {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val storage=SecureSessionStore(ctx)
        storage.set("etd:instrumentation_test", "sensitive value")
        assertEquals("sensitive value",storage.get("etd:instrumentation_test"))
        storage.remove("etd:instrumentation_test")
        assertNull(storage.get("etd:instrumentation_test"))
    }
    @Test fun nativeTrustRecordCannotBeAccessedAsWebKey() {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val storage=SecureSessionStore(ctx)
        assertThrows(IllegalArgumentException::class.java) {storage.get("native:verified")}
    }
}
