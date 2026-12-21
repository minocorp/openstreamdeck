package ai.minocorp.openstreamdeck.app

import android.content.Context
import android.os.Build
import android.provider.Settings

fun interface DeviceNameProvider {
    fun deviceName(): String
}

class AndroidDeviceNameProvider(context: Context) : DeviceNameProvider {
    private val appContext = context.applicationContext

    override fun deviceName(): String {
        val friendly = runCatching {
            Settings.Global.getString(appContext.contentResolver, Settings.Global.DEVICE_NAME)
        }.getOrNull()?.trim()
        if (!friendly.isNullOrEmpty()) return friendly
        return Build.MODEL.orEmpty().ifBlank { "Android" }
    }
}
