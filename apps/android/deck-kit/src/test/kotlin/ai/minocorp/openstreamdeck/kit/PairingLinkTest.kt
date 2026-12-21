package ai.minocorp.openstreamdeck.kit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertNotNull
import org.junit.Test

class PairingLinkTest {
    private val id = "4a890905b2da19458038b4ad0b134fac"
    private val fingerprint = "528616d4c08ae8594fa85e875f2f9580bd028257030faec9df917a84b8df3d8d"
    private val code = "ea832aad40dc11c54cd1a24003fd8632"

    private fun parseQuery(query: String): PairingLink? =
        PairingLink.parse("openstreamdeck://pair?$query")

    @Test
    fun readsEveryField() {
        val link = parseQuery(
            "id=$id&host=192.168.0.10,100.64.0.2&port=33250&fp=${fingerprint.uppercase()}&code=$code"
        )
        assertNotNull(link)
        link!!
        assertEquals(id, link.desktopId)
        assertEquals(listOf("192.168.0.10", "100.64.0.2"), link.hosts)
        assertEquals(33250, link.port)
        assertEquals(32, link.fingerprint.size)
        assertEquals(0x52.toByte(), link.fingerprint.first())
        assertEquals(code, link.code)

        val computer = Computer(link)
        assertEquals(id, computer.id)
        assertEquals(listOf("192.168.0.10", "100.64.0.2"), computer.hosts)
        assertEquals(fingerprint, computer.fingerprintHex)
    }

    @Test
    fun rejectsMissingOrMalformedFields() {
        val malformed = listOf(
            "host=10.0.0.1&port=33250&fp=FP&code=CODE",
            "id=ID&port=33250&fp=FP&code=CODE",
            "id=ID&host=10.0.0.1&port=0&fp=FP&code=CODE",
            "id=ID&host=10.0.0.1&port=70000&fp=FP&code=CODE",
            "id=ID&host=10.0.0.1&port=33250&fp=abc&code=CODE",
            "id=ID&host=10.0.0.1&port=33250&fp=FP&code=zz832aad40dc11c54cd1a24003fd8632",
        )
        for (template in malformed) {
            val query = template
                .replace("ID", id)
                .replace("FP", fingerprint)
                .replace("CODE", code)
            assertNull("Expected null for $query", parseQuery(query))
        }
    }

    @Test
    fun rejectsOtherLinks() {
        assertNull(PairingLink.parse("https://example.com/pair?id=$id"))
        assertNull(PairingLink.parse("openstreamdeck://open?id=$id"))
        assertNull(PairingLink.parse("not a url at all"))
    }
}
