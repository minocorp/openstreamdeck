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

    var body: some View {
        NavigationStack {
            VStack(spacing: DeckSpacing.xl) {
                ZStack {
                    if model.pairingLink == nil {
                        QRScanner(onCode: scanned)
                    } else {
                        Color.black
                    }
                    ScannerFrame()
                        .stroke(isConnecting ? .yellow : .white, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                        .frame(width: isConnecting ? 170 : 220, height: isConnecting ? 170 : 220)
                    if isConnecting {
                        ProgressView()
                            .controlSize(.large)
                            .tint(.white)
                    }
                }
                .animation(.spring(duration: 0.35), value: isConnecting)
                .aspectRatio(1, contentMode: .fit)
                .frame(maxWidth: 440)
                .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))

                VStack(spacing: DeckSpacing.sm) {
                    Text(headline)
                        .font(.title3.weight(.semibold))
                    Text(detail)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .opacity(isConnecting ? 0 : 1)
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
            .sensoryFeedback(.success, trigger: model.pairingLink) { _, link in link != nil }
            .sensoryFeedback(.error, trigger: failure) { _, failure in failure != nil }
        }
    }

    private var headline: String {
        switch failure {
        case nil where isConnecting: String(localized: "Connecting…")
        case nil where foreignCode: String(localized: "This isn't an OpenStreamDeck code")
        case nil: String(localized: "Scan the code on your Mac")
        case .some: String(localized: "Couldn't Connect")
        }
    }

    private var detail: String {
        switch failure {
        case nil: String(localized: "In OpenStreamDeck in the Mac menu bar, choose Connect Phone to show a code.")
        case .unreachable: String(localized: "Make sure this device and your Mac are on the same network.")
        case .incompatible: String(localized: "Update OpenStreamDeck on both devices.")
        case .pairingCodeInvalid, .tokenInvalid: String(localized: "This code has expired or was already used. Show a new code on your Mac.")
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
