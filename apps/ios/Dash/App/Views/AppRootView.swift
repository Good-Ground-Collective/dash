import SwiftUI

/// Home when a device token is stored, the sign-in screen when not, a spinner until that is known, and
/// a way to recover when the token cannot be read.
struct AppRootView: View {
    let signInState: SignInState
    let client: DashClient
    let signIn: SignIn
    let router: NotificationRouter
    let pushRegistration: PushRegistration
    let notificationReconciler: NotificationReconciler
    let signOut: () async -> Void

    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            switch signInState.status {
            case .unknown:
                ProgressView()
            case .signedIn:
                SignedInView(
                    client: client,
                    router: router,
                    pushRegistration: pushRegistration,
                    notificationReconciler: notificationReconciler,
                    signOut: signOut
                )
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

#Preview {
    let client = DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
    AppRootView(
        signInState: SignInState(loadToken: { nil }),
        client: client,
        signIn: SignIn(authenticate: PlatformPasskeyCeremony().authenticate, saveToken: { _ in }),
        router: NotificationRouter(),
        pushRegistration: PushRegistration(
            client: client,
            environment: .sandbox,
            requestAuthorization: { _ in false },
            registerForRemoteNotifications: {}
        ),
        notificationReconciler: NotificationReconciler(
            deliveredNotifications: { [] },
            removeDelivered: { _ in },
            setBadgeCount: { _ in }
        ),
        signOut: {}
    )
}
