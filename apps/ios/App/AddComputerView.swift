import DeckKit
import DeckUI
import SwiftUI
import UniformTypeIdentifiers

struct AddComputerView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.deckHapticsEnabled) private var hapticsEnabled

    @State private var foreignCode = false
    @State private var foreignResetTask: Task<Void, Never>?

    private var failure: DeckSession.Failure? {
        guard model.pairingLink != nil, case .failed(let failure) = model.session?.state else { return nil }
        return failure
    }

    private var isConnecting: Bool { model.pairingLink != nil && failure == nil }
    private var isScanning: Bool { model.pairingLink == nil && !model.didPair }
    private var isCompactHeight: Bool { verticalSizeClass == .compact }

    private var frameColor: Color {
        if model.didPair { return DeckColor.success }
        if failure != nil { return DeckColor.failure }
        if isConnecting { return .yellow }
        if foreignCode { return DeckColor.warning }
        return .white
    }

    private var failureSymbol: String {
        switch failure {
        case .localNetworkDenied: "wifi.exclamationmark"
        case .incompatible: "arrow.down.circle"
        case .pairingCodeInvalid, .tokenInvalid: "clock.badge.exclamationmark"
        case .unreachable, nil: "xmark"
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if isCompactHeight {
                    HStack(spacing: DeckSpacing.xl) {
                        viewfinder
                            .frame(maxHeight: 240)
                        ScrollView {
                            details
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .scrollBounceBehavior(.basedOnSize)
                        .defaultScrollAnchor(.center, for: .alignment)
                        .frame(maxWidth: 320)
                    }
                    .padding(.horizontal, DeckSpacing.xl)
                    .padding(.vertical, DeckSpacing.md)
                } else {
                    // Large text scrolls below the camera instead of squeezing it away.
                    ScrollView {
                        VStack(spacing: DeckSpacing.xl) {
                            viewfinder
                                .frame(maxWidth: 360)
                            details
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.horizontal, DeckSpacing.xl)
                        .padding(.vertical, DeckSpacing.sm)
                    }
                    .scrollBounceBehavior(.basedOnSize)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(DeckColor.background)
            .navigationTitle("Add Computer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) { dismiss() }
                }
            }
            .sensoryFeedback(.success, trigger: model.didPair) { _, paired in paired && hapticsEnabled }
            .sensoryFeedback(.error, trigger: failure) { _, failure in failure != nil && hapticsEnabled }
            .sensoryFeedback(.warning, trigger: foreignCode) { _, foreign in foreign && hapticsEnabled }
            .onDisappear { foreignResetTask?.cancel() }
        }
    }

    private var viewfinder: some View {
        GeometryReader { proxy in
            let side = min(proxy.size.width, proxy.size.height)
            let reticle = isScanning ? side * 0.64 : side * 0.5
            ZStack {
                if isScanning {
                    QRScanner(onCode: scanned)
                } else {
                    Color.black
                }
                ScannerFrame(cornerLength: min(36, reticle * 0.2), cornerRadius: min(20, reticle * 0.11))
                    .stroke(frameColor, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                    .frame(width: reticle, height: reticle)
                if isConnecting {
                    ProgressView()
                        .controlSize(.large)
                        .tint(.white)
                } else if model.didPair {
                    Image(systemName: "checkmark")
                        .font(.system(size: min(56, side * 0.24), weight: .semibold))
                        .foregroundStyle(DeckColor.success)
                        .transition(reduceMotion ? .opacity : .scale(scale: 0.6).combined(with: .opacity))
                } else if failure != nil {
                    Image(systemName: failureSymbol)
                        .font(.system(size: min(48, side * 0.22), weight: .semibold))
                        .foregroundStyle(DeckColor.failure)
                        .transition(.opacity)
                }
            }
            .frame(width: side, height: side)
            // Its square cannot grow with the text; the headline below carries what matters.
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
            .clipShape(RoundedRectangle(cornerRadius: min(28, side * 0.1), style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: min(28, side * 0.1), style: .continuous)
                    .strokeBorder(.white.opacity(0.08), lineWidth: 0.75)
            )
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .aspectRatio(1, contentMode: .fit)
        .animation(reduceMotion ? .easeInOut(duration: 0.2) : .spring(duration: 0.35), value: isScanning)
        .animation(reduceMotion ? .easeInOut(duration: 0.2) : .spring(duration: 0.35), value: model.didPair)
        .animation(.easeInOut(duration: 0.2), value: failure)
        .animation(.easeInOut(duration: 0.2), value: foreignCode)
    }

    private var details: some View {
        VStack(alignment: isCompactHeight ? .leading : .center, spacing: DeckSpacing.sm) {
            Text(headline)
                .font(.title3.weight(.semibold))
            Text(detail)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .opacity(isScanning || failure != nil ? 1 : 0)

            actions
                .padding(.top, DeckSpacing.sm)
        }
        .multilineTextAlignment(isCompactHeight ? .leading : .center)
    }

    @ViewBuilder private var actions: some View {
        if let failure {
            HStack(spacing: DeckSpacing.sm) {
                if failure == .localNetworkDenied {
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)

                    Button("Try Again", action: model.retryPairing)
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                } else {
                    Button("Scan Again", action: model.cancelPairing)
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                }
            }
        } else if isScanning {
            PasteButton(payloadType: PastedLink.self) { items in
                if let value = items.first?.value {
                    scanned(value)
                }
            }
            .buttonBorderShape(.capsule)
            .labelStyle(.titleAndIcon)
        }
    }

    private var headline: String {
        switch failure {
        case nil where model.didPair: String(localized: "Connected")
        case nil where isConnecting: String(localized: "Connecting…")
        case nil where foreignCode: String(localized: "This isn't an OpenStreamDeck code")
        case nil: String(localized: "Scan the code on your computer")
        case .localNetworkDenied: String(localized: "Local Network Access Needed")
        case .some: String(localized: "Couldn't Connect")
        }
    }

    private var detail: String {
        switch failure {
        case nil: String(localized: "In OpenStreamDeck on your computer, choose Connect Phone to show a code.")
        case .unreachable: String(localized: "Make sure this device and your computer are on the same network.")
        case .incompatible: String(localized: "Update OpenStreamDeck on both devices.")
        case .pairingCodeInvalid, .tokenInvalid: String(localized: "This code has expired or was already used. Show a new code on your computer.")
        case .localNetworkDenied: String(localized: "Allow local network access in Settings to connect to computers on your network.")
        }
    }

    private func scanned(_ value: String) {
        guard let link = PairingLink(string: value) else {
            foreignCode = true
            foreignResetTask?.cancel()
            foreignResetTask = Task {
                try? await Task.sleep(for: .milliseconds(2500))
                guard !Task.isCancelled else { return }
                foreignCode = false
            }
            return
        }
        foreignResetTask?.cancel()
        foreignCode = false
        model.pair(link)
    }
}

private struct PastedLink: Transferable, Sendable {
    let value: String

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(importedContentType: .url) { data in
            PastedLink(value: String(decoding: data, as: UTF8.self))
        }
        DataRepresentation(importedContentType: .utf8PlainText) { data in
            PastedLink(value: String(decoding: data, as: UTF8.self))
        }
    }
}
