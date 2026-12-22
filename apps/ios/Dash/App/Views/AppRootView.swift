import SwiftUI

/// Home when a device token is stored, the sign-in screen when not, a spinner until that is known, and
/// a way to recover when the token cannot be read.
struct AppRootView: View {
    let signInState: SignInState
    let client: DashClient
    let signIn: SignIn

    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            switch signInState.status {
            case .unknown:
                ProgressView()
            case .signedIn:
                SignedInView(client: client)
            case .signedOut:
                SignInView(signIn: signIn, didSignIn: signInState.markSignedIn)
            case .unreadable(let canSignInAgain):
                UnreadableSignInView(
                    canSignInAgain: canSignInAgain,
                    retry: signInState.retryReadingToken,
                    signInAgain: signInState.markSignedOut
                )
            }
        }
        .onChange(of: scenePhase, initial: true) {
            if scenePhase == .active {
                signInState.readTokenIfUnknown()
            }
        }
    }
}

private struct SignedInView: View {
    let client: DashClient

    @State private var showsSettings = false

    var body: some View {
        NavigationStack {
            HomeView()
                .toolbar {
                    Button("Settings", systemImage: "gearshape") {
                        showsSettings = true
                    }
                }
                .sheet(isPresented: $showsSettings) {
                    NavigationStack {
                        SettingsView(client: client)
                    }
                }
        }
    }
}

#Preview {
    AppRootView(
        signInState: SignInState(loadToken: { nil }),
        client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}),
        signIn: SignIn(authenticate: PlatformPasskeyCeremony().authenticate, saveToken: { _ in })
    )
}
