import Foundation
import Testing

@testable import Dash

struct DashClientPushRegistrationTests {
    private func makeClient(server: StubServer, store: MemoryTokenStore) -> DashClient {
        DashClient(
            loadToken: store.loadToken,
            deleteToken: store.deleteToken,
            session: server.makeSession(),
            didSignOut: {}
        )
    }

    @Test(arguments: [204, 401, 500])
    func signOutRemovesTheRegistrationBeforeForgettingTheToken(status: Int) async throws {
        let server = StubServer { request in
            request.method == "DELETE" ? StubResponse(status: status) : .json(#"{"success":true}"#)
        }
        let store = MemoryTokenStore(token: "fake-token")

        await makeClient(server: server, store: store).signOut()

        #expect(
            server.requests.map { "\($0.method) \($0.path)" } == [
                "DELETE /mc/api/push/apns",
                "POST /mc/api/auth/device-tokens/sign-out",
            ]
        )
        let removal = try #require(server.requests.first)
        #expect(removal.header("Authorization") == "Bearer fake-token")
        #expect(removal.body.isEmpty)
        #expect(try store.loadToken() == nil)
    }
}
