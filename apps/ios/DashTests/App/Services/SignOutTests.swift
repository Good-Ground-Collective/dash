import Foundation
import Testing

@testable import Dash

struct SignOutTests {
    @Test(arguments: [204, 401, 500])
    func removesThePushRegistrationBeforeForgettingTheToken(status: Int) async throws {
        let server = StubServer { request in
            request.method == "DELETE" ? StubResponse(status: status) : .json(#"{"success":true}"#)
        }
        let store = MemoryTokenStore(token: "fake-token")
        var requestCountsAtSignOut: [Int] = []
        let client = DashClient(
            loadToken: store.loadToken,
            deleteToken: store.deleteToken,
            session: server.makeSession(),
            didSignOut: { requestCountsAtSignOut.append(server.requests.count) }
        )

        await SignOut(client: client).run()

        #expect(
            server.requests.map { "\($0.method) \($0.path)" } == [
                "DELETE /mc/api/push/apns",
                "POST /mc/api/auth/device-tokens/sign-out",
            ]
        )
        #expect(server.requests.map { $0.header("Authorization") } == ["Bearer fake-token", "Bearer fake-token"])
        #expect(requestCountsAtSignOut == [2])
        #expect(try store.loadToken() == nil)
    }
}
