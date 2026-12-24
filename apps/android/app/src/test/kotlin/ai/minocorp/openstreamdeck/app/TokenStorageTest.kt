package ai.minocorp.openstreamdeck.app

import androidx.datastore.core.CorruptionException
import com.google.crypto.tink.Aead
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStoreException
import java.security.ProviderException
import javax.crypto.AEADBadTagException

class TokenStorageTest {

    private object PlainAead : Aead {
        override fun encrypt(plaintext: ByteArray, associatedData: ByteArray): ByteArray = plaintext

        override fun decrypt(ciphertext: ByteArray, associatedData: ByteArray): ByteArray {
            if (ciphertext.first() != '{'.code.toByte()) throw GeneralSecurityException("not sealed by this key")
            return ciphertext
        }
    }

    private suspend fun failureOf(serializer: TokenSerializer, bytes: ByteArray): Throwable? =
        runCatching { serializer.readFrom(ByteArrayInputStream(bytes)) }.exceptionOrNull()

    @Test
    fun keepsTheTokensWhileTheKeyIsUnavailable() = runTest {
        var available = false
        val serializer = TokenSerializer { if (available) PlainAead else throw IOException("busy") }
        val stored = ByteArrayOutputStream()
        TokenSerializer { PlainAead }.writeTo(StoredTokens(mapOf("desk" to "tok")), stored)

        // A CorruptionException is what makes the store replace the file.
        val failure = failureOf(serializer, stored.toByteArray())
        assertTrue(failure is IOException && failure !is CorruptionException)

        available = true
        assertEquals(mapOf("desk" to "tok"), serializer.readFrom(ByteArrayInputStream(stored.toByteArray())).tokens)
    }

    @Test
    fun replacesTokensThatCannotBeDecrypted() = runTest {
        assertTrue(failureOf(TokenSerializer { PlainAead }, byteArrayOf(1, 2, 3)) is CorruptionException)
    }

    @Test
    fun aKeysetIsLostOnlyWhenItCanNeverBeOpenedAgain() {
        val passing = KeyStoreException("the master key exists but is unusable", ProviderException("busy"))
        assertFalse(isKeysetLost(passing, masterKeyExists = true))
        assertTrue(isKeysetLost(passing, masterKeyExists = false))
        assertTrue(isKeysetLost(GeneralSecurityException(AEADBadTagException()), masterKeyExists = true))
    }
}
