import Foundation
import Testing

@testable import Dash

nonisolated final class MemoryTokenStore: DeviceTokenStoring, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?

    init(token: String? = nil) {
        self.token = token
    }

    func loadToken() throws -> String? { lock.withLock { token } }
    func saveToken(_ token: String) throws { lock.withLock { self.token = token } }
    func deleteToken() throws { lock.withLock { token = nil } }
}

@Suite(.serialized)
struct DashClientTests {
    private struct Pong: Decodable, Equatable { let ok: Bool }
    private struct Ping: Encodable { let n: Int }

    private func makeClient(
        server: StubServer,
        store: MemoryTokenStore,
        didSignOut: @escaping @MainActor () -> Void = {}
    ) -> DashClient {
        DashClient(tokenStore: store, session: server.makeSession(), didSignOut: didSignOut)
    }

    @Test func baseURLIsTheMissionControlMount() {
        #expect(DashClient.productionBaseURL.absoluteString == "https://dash.doublel.studio/mc")
    }

    @Test func getSendsBearerAndAcceptWithoutCookieOrOrigin() async throws {
        let server = StubServer { _ in .json(#"{"ok":true}"#) }
        let client = makeClient(server: server, store: MemoryTokenStore(token: "fake-token"))

        let pong = try await client.get("/api/ping", as: Pong.self)

        let request = try #require(server.requests.first)
        #expect(pong == Pong(ok: true))
        #expect(request.url.absoluteString == "https://dash.doublel.studio/mc/api/ping")
        #expect(request.header("Authorization") == "Bearer fake-token")
        #expect(request.header("Accept") == "application/json")
        #expect(request.header("Content-Type") == nil)
        #expect(request.header("Cookie") == nil)
        #expect(request.header("Origin") == nil)
    }

    @Test func postSendsJSONBody() async throws {
        let server = StubServer { _ in .json(#"{"ok":true}"#) }
        let client = makeClient(server: server, store: MemoryTokenStore(token: "fake-token"))

        _ = try await client.post("/api/ping", body: Ping(n: 3), as: Pong.self)

        let request = try #require(server.requests.first)
        #expect(request.method == "POST")
        #expect(request.header("Content-Type") == "application/json")
        #expect(request.json?["n"] as? Int == 3)
    }

    @Test func failsWithoutAStoredToken() async {
        let server = StubServer { _ in .json("{}") }
        let client = makeClient(server: server, store: MemoryTokenStore())

        await #expect(throws: DashClientError.notSignedIn) {
            try await client.get("/api/ping", as: Pong.self)
        }
        #expect(server.requests.isEmpty)
    }

    @Test func decodesErrorCodeAndMessage() async {
        let server = StubServer { _ in .json(#"{"code":"SOME_CODE","message":"Nope"}"#, status: 403) }
        let client = makeClient(server: server, store: MemoryTokenStore(token: "fake-token"))

        await #expect(
            throws: DashClientError.server(.init(status: 403, code: "SOME_CODE", message: "Nope", retryAfterSeconds: nil))
        ) {
            try await client.get("/api/ping", as: Pong.self)
        }
    }

    @Test func surfacesRetryAfterOnRateLimit() async throws {
        let server = StubServer { _ in
            .json(#"{"code":"RATE_LIMITED","message":"Slow down"}"#, status: 429, headers: ["Retry-After": "42"])
        }
        let client = makeClient(server: server, store: MemoryTokenStore(token: "fake-token"))

        let error = await #expect(throws: DashClientError.self) {
            try await client.get("/api/ping", as: Pong.self)
        }

        #expect(error?.isRateLimited == true)
        #expect(error?.retryAfterSeconds == 42)
    }

    @Test func unauthorizedDeletesTokenAndReturnsToSignIn() async throws {
        let store = MemoryTokenStore(token: "fake-token")
        let server = StubServer { _ in .json(#"{"code":"UNAUTHORIZED"}"#, status: 401) }
        var signedOut = false
        let client = makeClient(server: server, store: store, didSignOut: { signedOut = true })

        await #expect(throws: DashClientError.self) {
            try await client.get("/api/ping", as: Pong.self)
        }

        #expect(try store.loadToken() == nil)
        #expect(signedOut)
    }

    @Test func signOutCallsServerWithBearerAndNoOriginThenDeletesToken() async throws {
        let store = MemoryTokenStore(token: "fake-token")
        let server = StubServer { _ in .json(#"{"success":true}"#) }
        var signedOut = false
        let client = makeClient(server: server, store: store, didSignOut: { signedOut = true })

        await client.signOut()

        let request = try #require(server.requests.first)
        #expect(request.method == "POST")
        #expect(request.path == "/mc/api/auth/device-tokens/sign-out")
        #expect(request.header("Authorization") == "Bearer fake-token")
        #expect(request.header("Origin") == nil)
        #expect(request.header("Cookie") == nil)
        #expect(try store.loadToken() == nil)
        #expect(signedOut)
    }

    @Test func signOutDeletesTokenEvenWhenTheCallFails() async throws {
        let store = MemoryTokenStore(token: "fake-token")
        let server = StubServer { _ in .json(#"{"code":"SERVER_ERROR"}"#, status: 500) }
        let client = makeClient(server: server, store: store)

        await client.signOut()

        #expect(try store.loadToken() == nil)
    }
}
