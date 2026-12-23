@testable import Dash

extension ObjectivesStore {
    /// A store signed in against a stub server.
    static func stubbed(by server: StubServer) -> ObjectivesStore {
        let tokens = MemoryTokenStore(token: "fake-token")
        return ObjectivesStore(
            client: DashClient(
                loadToken: tokens.loadToken,
                deleteToken: tokens.deleteToken,
                session: server.makeSession(),
                didSignOut: {}
            )
        )
    }
}
