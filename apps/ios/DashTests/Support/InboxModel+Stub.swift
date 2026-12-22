@testable import Dash

extension InboxModel {
    /// An inbox signed in against a stub server.
    static func stubbed(by server: StubServer) -> InboxModel {
        let store = MemoryTokenStore(token: "fake-token")
        return InboxModel(
            client: DashClient(
                loadToken: store.loadToken,
                deleteToken: store.deleteToken,
                session: server.makeSession(),
                didSignOut: {}
            )
        )
    }
}
