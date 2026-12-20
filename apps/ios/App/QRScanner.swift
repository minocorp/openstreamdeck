@preconcurrency import AVFoundation
import DeckUI
import SwiftUI
import UIKit

struct QRScanner: View {
    let onCode: (String) -> Void
    @State private var access = AVCaptureDevice.authorizationStatus(for: .video)
    @Environment(\.openURL) private var openURL

    var body: some View {
        ZStack {
            Color.black
            switch access {
            case .authorized where AVCaptureDevice.default(for: .video) != nil:
                CameraPreview(onCode: onCode)
            case .authorized:
                notice("Camera Unavailable", "Open the code's link on this device instead.")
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
                }
            }
        }
        .environment(\.colorScheme, .dark)
        .accessibilityLabel("QR Camera")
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
}

@MainActor
private final class Camera: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    let session = AVCaptureSession()
    var onCode: (String) -> Void
    private let queue = DispatchQueue(label: "ai.minocorp.openstreamdeck.camera")
    private var last: String?

    init(onCode: @escaping (String) -> Void) {
        self.onCode = onCode
        super.init()
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input)
        else { return }
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else { return }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        output.metadataObjectTypes = [.qr]
    }

    func start() {
        queue.async { [session] in session.startRunning() }
    }

    func stop() {
        queue.async { [session] in session.stopRunning() }
    }

    nonisolated func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        let code = objects.lazy.compactMap { ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }.first
        MainActor.assumeIsolated {
            guard let code, code != last else { return }
            last = code
            onCode(code)
        }
    }
}
