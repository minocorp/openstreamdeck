package ai.minocorp.openstreamdeck.app

import ai.minocorp.openstreamdeck.ui.DeckSpacing
import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.compose.CameraXViewfinder
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import zxingcpp.BarcodeReader
import java.util.concurrent.Executors

private const val DUPLICATE_CODE_COOLDOWN_MS = 2500L

private enum class CameraAccess {
    NotDetermined,
    Granted,
    Denied,
}

@Composable
fun QrScanner(
    onCode: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val hasCamera = remember(context) {
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
    }
    var access by remember {
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        mutableStateOf(if (granted) CameraAccess.Granted else CameraAccess.NotDetermined)
    }

    // Re-check camera permission when returning from system Settings.
    LifecycleResumeEffect(context) {
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) {
            access = CameraAccess.Granted
        } else if (access == CameraAccess.Granted) {
            access = CameraAccess.Denied
        }
        onPauseOrDispose {}
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        access = if (granted) CameraAccess.Granted else CameraAccess.Denied
    }

    LaunchedEffect(access) {
        if (access == CameraAccess.NotDetermined) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    val cameraLabel = stringResource(R.string.qr_camera)
    Box(
        modifier = modifier
            .background(Color.Black)
            .semantics { contentDescription = cameraLabel },
        contentAlignment = Alignment.Center,
    ) {
        when {
            access == CameraAccess.Granted && hasCamera -> {
                CameraPreviewWithQrAnalysis(
                    onCode = onCode,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            access == CameraAccess.Granted -> {
                CameraNotice(
                    title = stringResource(R.string.camera_unavailable),
                    message = stringResource(R.string.camera_unavailable_description),
                )
            }
            access == CameraAccess.Denied -> {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(DeckSpacing.md),
                    modifier = Modifier.padding(DeckSpacing.xl),
                ) {
                    CameraNotice(
                        title = stringResource(R.string.camera_access_needed),
                        message = stringResource(R.string.camera_access_description),
                    )
                    OutlinedButton(
                        onClick = {
                            val intent = Intent(
                                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.fromParts("package", context.packageName, null),
                            )
                            context.startActivity(intent)
                        },
                        shape = CircleShape,
                    ) {
                        Text(stringResource(R.string.open_settings))
                    }
                }
            }
        }
    }
}

@Composable
private fun CameraPreviewWithQrAnalysis(
    onCode: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val currentOnCode by rememberUpdatedState(onCode)
    var surfaceRequest by remember { mutableStateOf<SurfaceRequest?>(null) }

    DisposableEffect(lifecycleOwner) {
        val mainExecutor = ContextCompat.getMainExecutor(context)
        val analysisExecutor = Executors.newSingleThreadExecutor()
        val reader = BarcodeReader(
            BarcodeReader.Options(
                formats = setOf(BarcodeReader.Format.QR_CODE),
                tryHarder = true,
                tryInvert = true,
                maxNumberOfSymbols = 1,
            ),
        )
        var lastScanned: String? = null
        var lastScannedAtMs = 0L
        var boundProvider: ProcessCameraProvider? = null

        val providerFuture = ProcessCameraProvider.getInstance(context)
        providerFuture.addListener(
            {
                val provider = runCatching { providerFuture.get() }.getOrNull() ?: return@addListener
                boundProvider = provider

                val preview = Preview.Builder().build().apply {
                    setSurfaceProvider(mainExecutor) { request ->
                        surfaceRequest = request
                    }
                }

                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                    .apply {
                        setAnalyzer(analysisExecutor) { imageProxy ->
                            try {
                                val text = imageProxy.use { proxy ->
                                    reader.read(proxy).firstOrNull()?.text
                                }
                                if (!text.isNullOrEmpty()) {
                                    val now = SystemClock.elapsedRealtime()
                                    val isDuplicate = text == lastScanned &&
                                        (now - lastScannedAtMs) < DUPLICATE_CODE_COOLDOWN_MS
                                    if (!isDuplicate) {
                                        lastScanned = text
                                        lastScannedAtMs = now
                                        mainExecutor.execute { currentOnCode(text) }
                                    }
                                }
                            } catch (_: Throwable) {
                                // Ignore transient frame decode failures.
                            }
                        }
                    }

                val selector = when {
                    runCatching { provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) }.getOrDefault(false) ->
                        CameraSelector.DEFAULT_BACK_CAMERA
                    runCatching { provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) }.getOrDefault(false) ->
                        CameraSelector.DEFAULT_FRONT_CAMERA
                    else -> CameraSelector.DEFAULT_BACK_CAMERA
                }

                try {
                    provider.unbindAll()
                    provider.bindToLifecycle(
                        lifecycleOwner,
                        selector,
                        preview,
                        analysis,
                    )
                } catch (_: Throwable) {
                    // Ignore if camera is unavailable or lifecycle already stopped.
                }
            },
            mainExecutor,
        )

        onDispose {
            try {
                boundProvider?.unbindAll()
            } catch (_: Throwable) {
                // Ignore cleanup failure.
            }
            analysisExecutor.shutdownNow()
        }
    }

    surfaceRequest?.let { request ->
        CameraXViewfinder(
            surfaceRequest = request,
            modifier = modifier,
        )
    }
}

@Composable
private fun CameraNotice(title: String, message: String) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(DeckSpacing.xs),
        modifier = Modifier.padding(horizontal = DeckSpacing.xl),
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
            color = Color.White,
            textAlign = TextAlign.Center,
        )
        Text(
            text = message,
            style = MaterialTheme.typography.bodySmall,
            color = Color.White.copy(alpha = 0.7f),
            textAlign = TextAlign.Center,
        )
    }
}
