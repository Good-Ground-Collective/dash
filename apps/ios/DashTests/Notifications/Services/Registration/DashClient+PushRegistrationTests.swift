import Foundation
import Testing

@testable import Dash

struct DashClientPushRegistrationTests {
    @Test func removingTheRegistrationSendsTheBearerAndNoBody() async throws {
        let server = StubServer { _ in StubResponse(status: 204, body: Data()) }
        let store = MemoryTokenStore(token: "fake-token")
        let client = DashClient(
            loadToken: store.loadToken,
            deleteToken: store.deleteToken,
            session: server.makeSession(),
            didSignOut: {}
        )

        await client.removePushRegistration()

        let request = try #require(server.requests.first)
        #expect(request.method == "DELETE")
        #expect(request.path == "/mc/api/push/apns")
        #expect(request.header("Authorization") == "Bearer fake-token")
        #expect(request.body.isEmpty)
    }
}
