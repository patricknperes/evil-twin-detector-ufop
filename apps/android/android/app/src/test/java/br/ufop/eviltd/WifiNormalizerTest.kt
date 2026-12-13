package br.ufop.eviltd

import org.junit.Assert.*
import org.junit.Test

class WifiNormalizerTest {
    @Test fun mapsDocumentedChannelFrequencies() {
        assertEquals(1, WifiNormalizer.channel(2412))
        assertEquals(14, WifiNormalizer.channel(2484))
        assertEquals(36, WifiNormalizer.channel(5180))
        assertEquals(2, WifiNormalizer.channel(5935))
        assertEquals(1, WifiNormalizer.channel(5955))
        assertNull(WifiNormalizer.channel(2577))
        assertNull(WifiNormalizer.channel(0))
    }
    @Test fun securityIndicatesAdvertisedCapabilitiesNotAttack() {
        assertEquals("OPEN", WifiNormalizer.security("[ESS]"))
        assertEquals("WPA2", WifiNormalizer.security("[RSN-PSK-CCMP][ESS]"))
        assertEquals("WPA3_PERSONAL", WifiNormalizer.security("[RSN-SAE-CCMP][ESS]"))
        assertEquals("WPA2_WPA3_TRANSITION", WifiNormalizer.security("[RSN-PSK+SAE-CCMP][ESS]"))
        assertNull(WifiNormalizer.security(null))
    }
}
