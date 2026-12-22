package ai.minocorp.openstreamdeck.kit

import org.junit.Assert.assertEquals
import org.junit.Test

class ComputerTest {
    @Test
    fun displayNameFallsBackToIdWhenBlank() {
        val unnamed = Computer(
            id = "0123456789abcdef0123456789abcdef",
            name = "   ",
            hosts = listOf("192.168.1.10"),
            port = 33250,
            fingerprint = ByteArray(32),
        )
        assertEquals("0123456789abcdef0123456789abcdef", unnamed.displayName)

        val named = unnamed.copy(name = "  Studio PC  ")
        assertEquals("Studio PC", named.displayName)
    }

    @Test
    fun addressesPrependsMdnsAndDeduplicatesHosts() {
        val computer = Computer(
            id = "0123456789abcdef0123456789abcdef",
            name = "Desktop",
            hosts = listOf(
                " 192.168.1.10 ",
                "",
                "0123456789abcdef0123456789abcdef.local",
                "192.168.1.10",
                "100.64.0.5",
            ),
            port = 33250,
            fingerprint = ByteArray(32),
        )

        assertEquals(
            listOf(
                "0123456789abcdef0123456789abcdef.local",
                "192.168.1.10",
                "100.64.0.5",
            ),
            computer.addresses,
        )
    }
}
