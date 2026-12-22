@preconcurrency import AVFoundation
import DeckUI
import SwiftUI
import UIKit

struct QRScanner: View {
    let onCode: (String) -> Void
    @State private var access = AVCaptureDevice.authorizationStatus(for: .video)
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            Color.black
            switch access {
            case .authorized where AVCaptureDevice.default(for: .video) != nil:
                CameraPreview(onCode: onCode)
            case .authorized:
                notice("Camera Unavailable", "Open or paste the pairing link on this device instead.")
            case .notDetermined:
                Color.black.task {
                    access = await AVCaptureDevice.requestAccess(for: .video) ? .authorized : .denied
                }
            default:
                VStack(spacing: DeckSpacing.md) {
                    notice("Camera Access Needed", "Allow camera access in Settings to scan the code.")
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                }
            }
        }
        .environment(\.colorScheme, .dark)
        .accessibilityLabel("QR Camera")
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                access = AVCaptureDevice.authorizationStatus(for: .video)
            }
        }
    }

    private func notice(_ title: LocalizedStringKey, _ message: LocalizedStringKey) -> some View {
        VStack(spacing: DeckSpacing.xs) {
            Text(title).font(.headline)
            Text(message).font(.footnote).foregroundStyle(.secondary)
        }
        .multilineTextAlignment(.center)
        .padding(DeckSpacing.xl)
    }
}

private struct CameraPreview: UIViewRepresentable {
    let onCode: (String) -> Void

    func makeCoordinator() -> Camera { Camera(onCode: onCode) }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.previewLayer.videoGravity = .resizeAspectFill
        view.previewLayer.session = context.coordinator.session
        if let device = context.coordinator.device { view.keepUpright(device) }
        context.coordinator.start()
        return view
    }

    func updateUIView(_ view: PreviewView, context: Context) {
        context.coordinator.onCode = onCode
    }

    static func dismantleUIView(_ view: PreviewView, coordinator: Camera) {
        coordinator.stop()
    }
}

private final class PreviewView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    private var rotation: AVCaptureDevice.RotationCoordinator?
    private var observation: NSKeyValueObservation?

    func keepUpright(_ device: AVCaptureDevice) {
        let rotation = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: previewLayer)
        self.rotation = rotation
        observation = rotation.observe(\.videoRotationAngleForHorizonLevelPreview, options: [.initial, .new]) { [weak self] rotation, _ in
            let angle = rotation.videoRotationAngleForHorizonLevelPreview
            MainActor.assumeIsolated { self?.previewLayer.connection?.videoRotationAngle = angle }
        }
    }
}

@MainActor
private final class Camera: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    let session = AVCaptureSession()
    let device = AVCaptureDevice.default(for: .video)
    var onCode: (String) -> Void
    private let queue = DispatchQueue(label: "ai.minocorp.openstreamdeck.camera")
    private var configured = false
    private var last: String?
    private var resetTask: Task<Void, Never>?

    init(onCode: @escaping (String) -> Void) {
        self.onCode = onCode
        super.init()
    }

    func start() {
        let shouldConfigure = !configured
        configured = true
        let session = self.session
        let device = self.device
        let delegate: any AVCaptureMetadataOutputObjectsDelegate = self
        queue.async {
            if shouldConfigure, let device {
                session.beginConfiguration()
                defer { session.commitConfiguration() }
                if let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) {
                    session.addInput(input)
                }
                let output = AVCaptureMetadataOutput()
                if session.canAddOutput(output) {
                    session.addOutput(output)
                    output.setMetadataObjectsDelegate(delegate, queue: .main)
                    output.metadataObjectTypes = [.qr]
                }
            }
            if !session.isRunning {
                session.startRunning()
            }
        }
    }

    func stop() {
        resetTask?.cancel()
        resetTask = nil
        let session = self.session
        queue.async {
            if session.isRunning {
                session.stopRunning()
            }
        }
    }

    nonisolated func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        let code = objects.lazy.compactMap { ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }.first
        MainActor.assumeIsolated {
            guard let code, code != last else { return }
            last = code
            resetTask?.cancel()
            resetTask = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(2500))
                guard !Task.isCancelled else { return }
                self?.last = nil
            }
            onCode(code)
        }
    }
}
