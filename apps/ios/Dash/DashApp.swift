import SwiftUI

@main
struct DashApp: App {
    @State private var signInState: SignInState
    private let client: DashClient
    private let signIn: SignIn

    init() {
        let store = KeychainDeviceTokenStore()
        let signInState = SignInState(loadToken: store.loadToken)
        _signInState = State(initialValue: signInState)
        client = DashClient(
            loadToken: store.loadToken,
            deleteToken: store.deleteToken,
            didSignOut: { signInState.markSignedOut() }
        )
        signIn = SignIn(authenticate: PlatformPasskeyCeremony().authenticate, saveToken: store.saveToken)
    }

    var body: some Scene {
        WindowGroup {
            AppRootView(signInState: signInState, client: client, signIn: signIn)
        }
    }
}
