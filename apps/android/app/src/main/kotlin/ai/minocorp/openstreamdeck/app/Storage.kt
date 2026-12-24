package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.Computer
import ai.minocorp.openstreamdeck.kit.DeckSession
import android.content.Context
import android.security.keystore.KeyPermanentlyInvalidatedException
import androidx.core.content.edit
import androidx.datastore.core.CorruptionException
import androidx.datastore.core.DataStore
import androidx.datastore.core.DataStoreFactory
import androidx.datastore.core.Serializer
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.RegistryConfiguration
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import kotlinx.coroutines.flow.first
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.CharConversionException
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.AEADBadTagException

data class PersistedAppState(
    val computers: List<Computer> = emptyList(),
    val currentId: String? = null,
    val keepAwake: Boolean = true,
    val hapticsEnabled: Boolean = true,
    val customDeviceName: String = "",
    val lastGrid: DeckSession.Grid = DeckSession.Grid.Standard,
)

interface AppStore {
    suspend fun loadState(): PersistedAppState
    suspend fun saveState(state: PersistedAppState)
    suspend fun tokenFor(desktopId: String): String?
    suspend fun setToken(desktopId: String, token: String)
    suspend fun removeToken(desktopId: String)
    suspend fun removeTokensExcept(desktopIds: Set<String>)
}

@Serializable
private data class StoredComputer(
    val id: String,
    val name: String,
    val hosts: List<String>,
    val port: Int,
    val fingerprintHex: String,
)

@Serializable
private data class StoredAppState(
    val computers: List<StoredComputer> = emptyList(),
    val currentId: String? = null,
    val keepAwake: Boolean = true,
    val hapticsEnabled: Boolean = true,
    val customDeviceName: String = "",
    val lastGridColumns: Int = DeckSession.Grid.Standard.columns,
    val lastGridRows: Int = DeckSession.Grid.Standard.rows,
)

@Serializable
internal data class StoredTokens(
    val tokens: Map<String, String> = emptyMap(),
)

private val storageJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
}

private object AppStateSerializer : Serializer<StoredAppState> {
    override val defaultValue: StoredAppState = StoredAppState()

    override suspend fun readFrom(input: InputStream): StoredAppState {
        val text = input.readBytes().decodeToString()
        if (text.isBlank()) return defaultValue
        return try {
            storageJson.decodeFromString<StoredAppState>(text)
        } catch (error: Exception) {
            throw CorruptionException("Corrupt app state", error)
        }
    }

    override suspend fun writeTo(t: StoredAppState, output: OutputStream) {
        output.write(storageJson.encodeToString(t).encodeToByteArray())
    }
}

/**
 * The key that seals the tokens. [aead] throws an [IOException] while it cannot be had but may come back, and
 * replaces it only when what it sealed is lost for good.
 */
internal fun interface TokenKey {
    fun aead(): Aead
}

internal class TokenSerializer(
    private val key: TokenKey,
) : Serializer<StoredTokens> {
    private val associatedData = "ai.minocorp.openstreamdeck.tokens".encodeToByteArray()

    override val defaultValue: StoredTokens = StoredTokens()

    override suspend fun readFrom(input: InputStream): StoredTokens {
        val encrypted = input.readBytes()
        if (encrypted.isEmpty()) return defaultValue
        val aead = key.aead()
        return try {
            storageJson.decodeFromString<StoredTokens>(aead.decrypt(encrypted, associatedData).decodeToString())
        } catch (error: GeneralSecurityException) {
            throw CorruptionException("Unable to decrypt stored tokens", error)
        } catch (error: SerializationException) {
            throw CorruptionException("Corrupt stored tokens", error)
        }
    }

    override suspend fun writeTo(t: StoredTokens, output: OutputStream) {
        val plaintext = storageJson.encodeToString(t).encodeToByteArray()
        output.write(key.aead().encrypt(plaintext, associatedData))
    }
}

/** Whether a failure to open the keyset means it can never be opened again, rather than not right now. */
internal fun isKeysetLost(error: Throwable, masterKeyExists: Boolean): Boolean =
    !masterKeyExists || generateSequence(error) { it.cause }.any {
        it is AEADBadTagException || it is KeyPermanentlyInvalidatedException || it is CharConversionException
    }

/** A Tink keyset, itself sealed by a key in the Android Keystore. */
private class KeystoreTokenKey(
    private val context: Context,
) : TokenKey {
    private var cached: Aead? = null

    @Synchronized
    override fun aead(): Aead {
        cached?.let { return it }
        AeadConfig.register()
        val built = try {
            build()
        } catch (error: Exception) {
            if (!isKeysetLost(error, masterKeyExists())) throw IOException("The token key is unavailable", error)
            context.getSharedPreferences(KEYSET_PREFS, Context.MODE_PRIVATE).edit(commit = true) { clear() }
            build()
        }
        cached = built
        return built
    }

    private fun build(): Aead =
        AndroidKeysetManager.Builder()
            .withSharedPref(context, KEYSET_NAME, KEYSET_PREFS)
            .withKeyTemplate(KeyTemplates.get("AES256_GCM"))
            .withMasterKeyUri("android-keystore://$MASTER_KEY_ALIAS")
            .build()
            .keysetHandle
            .getPrimitive(RegistryConfiguration.get(), Aead::class.java)

    // A Keystore that cannot answer says nothing about the key being gone.
    private fun masterKeyExists(): Boolean = runCatching {
        KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.containsAlias(MASTER_KEY_ALIAS)
    }.getOrDefault(true)

    private companion object {
        const val KEYSET_NAME = "openstreamdeck_token_keyset"
        const val KEYSET_PREFS = "openstreamdeck_token_keyset_prefs"
        const val MASTER_KEY_ALIAS = "ai_minocorp_openstreamdeck_master_key"
    }
}

class DataStoreAppStore(context: Context) : AppStore {
    private val appContext = context.applicationContext

    private val stateStore: DataStore<StoredAppState> = DataStoreFactory.create(
        serializer = AppStateSerializer,
        corruptionHandler = ReplaceFileCorruptionHandler { StoredAppState() },
        produceFile = { File(appContext.filesDir, "datastore/app_state.json") },
    )

    private val tokenStore: DataStore<StoredTokens> = DataStoreFactory.create(
        serializer = TokenSerializer(KeystoreTokenKey(appContext)),
        corruptionHandler = ReplaceFileCorruptionHandler { StoredTokens() },
        produceFile = { File(appContext.filesDir, "datastore/tokens.enc") },
    )

    override suspend fun loadState(): PersistedAppState {
        val stored = stateStore.data.first()
        val computers = stored.computers.mapNotNull { item ->
            runCatching {
                Computer.fromHexFingerprint(
                    id = item.id,
                    name = item.name,
                    hosts = item.hosts,
                    port = item.port,
                    fingerprintHex = item.fingerprintHex,
                )
            }.getOrNull()
        }
        val validCurrentId = stored.currentId?.takeIf { id -> computers.any { it.id == id } }
            ?: computers.firstOrNull()?.id
        val grid = DeckSession.Grid(
            columns = stored.lastGridColumns.coerceIn(1, 16),
            rows = stored.lastGridRows.coerceIn(1, 16),
        )
        return PersistedAppState(
            computers = computers,
            currentId = validCurrentId,
            keepAwake = stored.keepAwake,
            hapticsEnabled = stored.hapticsEnabled,
            customDeviceName = stored.customDeviceName,
            lastGrid = grid,
        )
    }

    override suspend fun saveState(state: PersistedAppState) {
        stateStore.updateData {
            StoredAppState(
                computers = state.computers.map { computer ->
                    StoredComputer(
                        id = computer.id,
                        name = computer.name,
                        hosts = computer.hosts,
                        port = computer.port,
                        fingerprintHex = computer.fingerprintHex,
                    )
                },
                currentId = state.currentId,
                keepAwake = state.keepAwake,
                hapticsEnabled = state.hapticsEnabled,
                customDeviceName = state.customDeviceName,
                lastGridColumns = state.lastGrid.columns,
                lastGridRows = state.lastGrid.rows,
            )
        }
    }

    override suspend fun tokenFor(desktopId: String): String? =
        tokenStore.data.first().tokens[desktopId]

    override suspend fun setToken(desktopId: String, token: String) {
        tokenStore.updateData { current ->
            current.copy(tokens = current.tokens + (desktopId to token))
        }
    }

    override suspend fun removeToken(desktopId: String) {
        tokenStore.updateData { current ->
            current.copy(tokens = current.tokens - desktopId)
        }
    }

    override suspend fun removeTokensExcept(desktopIds: Set<String>) {
        tokenStore.updateData { current ->
            val filtered = current.tokens.filterKeys { it in desktopIds }
            if (filtered.size == current.tokens.size) current else current.copy(tokens = filtered)
        }
    }
}
