import SwiftUI

@main
struct DashApp: App {
    private let session: AuthSession
    private let client: DashClient
    private let signIn: SignIn

    init() {
        let store = KeychainDeviceTokenStore()
        let session = AuthSession(store: store)
        self.session = session
        self.client = DashClient(tokenStore: store, didSignOut: { session.markSignedOut() })
        self.signIn = SignIn(ceremony: PlatformPasskeyCeremony(), tokenStore: store)
    }

    var body: some Scene {
        WindowGroup {
            AppRootView(session: session, client: client, signIn: signIn)
        }
    }
}
