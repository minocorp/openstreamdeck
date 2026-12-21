import DeckKit
import DeckUI
import SwiftUI

struct AddComputerView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var foreignCode = false

    private var failure: DeckSession.Failure? {
        guard model.pairingLink != nil, case .failed(let failure) = model.session?.state else { return nil }
        return failure
    }

    private var isConnecting: Bool { model.pairingLink != nil && failure == nil }
    private var isScanning: Bool { model.pairingLink == nil && !model.didPair }

    var body: some View {
        NavigationStack {
            VStack(spacing: DeckSpacing.xl) {
                ZStack {
                    if isScanning {
                        QRScanner(onCode: scanned)
                    } else {
                        Color.black
                    }
                    ScannerFrame()
                        .stroke(isScanning ? .white : .yellow, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                        .frame(width: isScanning ? 220 : 170, height: isScanning ? 220 : 170)
                    if isConnecting {
                        ProgressView()
                            .controlSize(.large)
                            .tint(.white)
                    } else if model.didPair {
                        Image(systemName: "checkmark")
                            .font(.system(size: 56, weight: .semibold))
                            .foregroundStyle(.white)
                            .transition(.scale(scale: 0.6).combined(with: .opacity))
                    }
                }
                .animation(.spring(duration: 0.35), value: isScanning)
                .animation(.spring(duration: 0.35), value: model.didPair)
                .aspectRatio(1, contentMode: .fit)
                .frame(maxWidth: 440)
                .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))

                VStack(spacing: DeckSpacing.sm) {
                    Text(headline)
                        .font(.title3.weight(.semibold))
                    Text(detail)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .opacity(isScanning || failure != nil ? 1 : 0)
                    if failure != nil {
                        Button("Scan Again", action: model.cancelPairing)
                            .buttonStyle(.borderedProminent)
                            .padding(.top, DeckSpacing.sm)
                    }
                }
                .multilineTextAlignment(.center)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, DeckSpacing.xl)
            .padding(.top, DeckSpacing.sm)
            .frame(maxWidth: .infinity)
            .background(DeckColor.background)
            .navigationTitle("Add Computer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) { dismiss() }
                }
            }
            .sensoryFeedback(.success, trigger: model.didPair) { _, paired in paired }
            .sensoryFeedback(.error, trigger: failure) { _, failure in failure != nil }
        }
    }

    private var headline: String {
        switch failure {
        case nil where model.didPair: String(localized: "Connected")
        case nil where isConnecting: String(localized: "Connecting…")
        case nil where foreignCode: String(localized: "This isn't an OpenStreamDeck code")
        case nil: String(localized: "Scan the code on your computer")
        case .some: String(localized: "Couldn't Connect")
        }
    }

    private var detail: String {
        switch failure {
        case nil: String(localized: "In OpenStreamDeck on your computer, choose Connect Phone to show a code.")
        case .unreachable: String(localized: "Make sure this device and your computer are on the same network.")
        case .incompatible: String(localized: "Update OpenStreamDeck on both devices.")
        case .pairingCodeInvalid, .tokenInvalid: String(localized: "This code has expired or was already used. Show a new code on your computer.")
        }
    }

    private func scanned(_ value: String) {
        guard let url = URL(string: value), let link = PairingLink(url) else {
            foreignCode = true
            return
        }
        foreignCode = false
        model.pair(link)
    }
}
