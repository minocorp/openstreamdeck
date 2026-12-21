package ai.minocorp.openstreamdeck.app

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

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
