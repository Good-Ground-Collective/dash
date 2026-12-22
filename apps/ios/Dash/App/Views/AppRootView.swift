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

/// Home and Settings. The inbox is read again each time the app comes to the foreground.
private struct SignedInView: View {
    let client: DashClient

    @State private var inbox: InboxModel
    @State private var showsSettings = false
    @Environment(\.scenePhase) private var scenePhase

    init(client: DashClient) {
        self.client = client
        _inbox = State(initialValue: InboxModel(client: client))
    }

    var body: some View {
        NavigationStack {
            HomeView(inbox: inbox)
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
        .task(id: scenePhase) {
            if scenePhase == .active {
                await inbox.refresh()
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
