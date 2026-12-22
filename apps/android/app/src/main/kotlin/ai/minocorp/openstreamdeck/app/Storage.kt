package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.Computer
import ai.minocorp.openstreamdeck.kit.DeckSession
import android.content.Context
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
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.security.GeneralSecurityException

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
private data class StoredTokens(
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

private class TinkTokenSerializer(
    private val context: Context,
) : Serializer<StoredTokens> {
    private val associatedData = "ai.minocorp.openstreamdeck.tokens".encodeToByteArray()

    @Volatile
    private var cachedAead: Aead? = null

    override val defaultValue: StoredTokens = StoredTokens()

    override suspend fun readFrom(input: InputStream): StoredTokens {
        val encrypted = input.readBytes()
        if (encrypted.isEmpty()) return defaultValue
        return try {
            val plaintext = aead().decrypt(encrypted, associatedData).decodeToString()
            storageJson.decodeFromString<StoredTokens>(plaintext)
        } catch (error: Exception) {
            resetKeyset()
            throw CorruptionException("Unable to decrypt stored tokens", error)
        }
    }

    override suspend fun writeTo(t: StoredTokens, output: OutputStream) {
        val plaintext = storageJson.encodeToString(t).encodeToByteArray()
        val encrypted = try {
            aead().encrypt(plaintext, associatedData)
        } catch (_: GeneralSecurityException) {
            resetKeyset()
            aead().encrypt(plaintext, associatedData)
        }
        output.write(encrypted)
    }

    private fun aead(): Aead {
        cachedAead?.let { return it }
        synchronized(this) {
            cachedAead?.let { return it }
            AeadConfig.register()
            val built = try {
                buildAead()
            } catch (_: Exception) {
                // Recover cleanly from Android 15/16 OEM Keystore InvalidKeyException / corrupt keysets.
                resetKeysetLocked()
                buildAead()
            }
            cachedAead = built
            return built
        }
    }

    private fun buildAead(): Aead {
        val handle = AndroidKeysetManager.Builder()
            .withSharedPref(context, KEYSET_NAME, KEYSET_PREFS)
            .withKeyTemplate(KeyTemplates.get("AES256_GCM"))
            .withMasterKeyUri(MASTER_KEY_URI)
            .build()
            .keysetHandle
        return handle.getPrimitive(RegistryConfiguration.get(), Aead::class.java)
    }

    private fun resetKeyset() {
        synchronized(this) {
            resetKeysetLocked()
        }
    }

    private fun resetKeysetLocked() {
        cachedAead = null
        context.getSharedPreferences(KEYSET_PREFS, Context.MODE_PRIVATE).edit(commit = true) { clear() }
    }

    companion object {
        private const val KEYSET_NAME = "openstreamdeck_token_keyset"
        private const val KEYSET_PREFS = "openstreamdeck_token_keyset_prefs"
        private const val MASTER_KEY_URI = "android-keystore://ai_minocorp_openstreamdeck_master_key"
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
        serializer = TinkTokenSerializer(appContext),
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
