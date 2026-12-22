import SwiftUI

/** The screen shown when no device token is stored. */
struct SignInView: View {
    let signIn: SignIn
    let didSignIn: () -> Void

    @State private var isWorking = false
    @State private var failureMessage: String?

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
            .disabled(isWorking)

            if let failureMessage {
                Text(failureMessage)
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
        }
        .padding()
    }

    private func signInWithPasskey() async {
        isWorking = true
        failureMessage = nil
        defer { isWorking = false }

        do {
            try await signIn.run(deviceName: UIDevice.current.name)
            didSignIn()
        } catch PasskeyCeremonyError.cancelled {
            return
        } catch {
            failureMessage = SignIn.message(for: error)
        }
    }
}
