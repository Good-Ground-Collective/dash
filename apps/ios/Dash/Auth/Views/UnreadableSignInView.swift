import SwiftUI

/// The screen shown when the stored sign-in cannot be read.
struct UnreadableSignInView: View {
    let canSignInAgain: Bool
    let retry: () -> Void
    let signInAgain: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Couldn't read your sign-in", systemImage: "exclamationmark.triangle")
        } description: {
            Text("Dash couldn't read the sign-in stored on this phone.")
        } actions: {
            Button("Try again", action: retry)
                .buttonStyle(.borderedProminent)

            if canSignInAgain {
                Button("Sign in again", action: signInAgain)
            }
        }
    }
}

#Preview {
    UnreadableSignInView(canSignInAgain: true, retry: {}, signInAgain: {})
}
