import SwiftUI

/// The screen shown when no device token is stored.
struct SignInView: View {
    let signIn: SignIn
    let didSignIn: () -> Void

    @State private var phase = Phase.idle

    private enum Phase: Equatable {
        case idle
        case signingIn
        case failed(String)
    }

    var body: some View {
        VStack(spacing: 24) {
            Text("Dash")
                .font(.largeTitle)

            Button {
                Task { await signInWithPasskey() }
            } label: {
                Text("Sign in with passkey")
            }
            .buttonStyle(.borderedProminent)
            .disabled(phase == .signingIn)

            if case .failed(let message) = phase {
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
        }
        .padding()
    }

    private func signInWithPasskey() async {
        phase = .signingIn
        do {
            try await signIn.run(deviceName: UIDevice.current.name)
            phase = .idle
            didSignIn()
        } catch PasskeyCeremonyError.cancelled {
            phase = .idle
        } catch is CancellationError {
            phase = .idle
        } catch {
            phase = .failed(SignIn.message(for: error))
        }
    }
}

#Preview {
    SignInView(signIn: SignIn(authenticate: PlatformPasskeyCeremony().authenticate, saveToken: { _ in }), didSignIn: {})
}
