package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.kit.FileDeckCache
import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import java.io.File

class OpenStreamDeckApp : Application() {
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    lateinit var model: AppModel
        private set

    override fun onCreate() {
        super.onCreate()
        model = AppModel(
            store = DataStoreAppStore(this),
            deviceNameProvider = AndroidDeviceNameProvider(this),
            hostResolver = NsdHostResolver(this),
            scope = appScope,
            snapshotStore = FileDeckCache(File(cacheDir, "DeckSnapshots")),
            networkMonitor = AndroidNetworkMonitor(this),
            imageDecoder = ImageDecoder.Android,
            isLocalNetworkAllowed = { isLocalNetworkAllowed(this) },
        )

        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                model.setActive(true)
            }

            override fun onStop(owner: LifecycleOwner) {
                model.setActive(false)
            }
        })
    }
}
