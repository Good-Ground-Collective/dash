import Foundation
import Security
import Synchronization
import Testing

@testable import Dash

private struct FakePasskeyCeremony: PasskeyCeremony {
    var result: Result<PasskeyAssertion, Error> = .success(
        PasskeyAssertion(
            credentialID: Data([1, 2, 3]),
            clientDataJSON: Data("client".utf8),
            authenticatorData: Data([4]),
            signature: Data([5]),
            userHandle: Data([6])
        )
    )

    func authenticate(options: PasskeyRequestOptions) async throws -> PasskeyAssertion {
        try result.get()
    }
}

struct SignInTests {
    nonisolated private static let optionsJSON = #"{"challenge":"AQID","rpId":"dash.doublel.studio"}"#
    nonisolated private static let mintJSON =
        #"{"token":"dash_device_fake","device":{"id":"d1","name":"iPhone","platform":"ios","createdAt":"2026-01-01T00:00:00.000Z"}}"#

    private func happyServer() -> StubServer {
        StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(Self.optionsJSON)
            }
            if request.path.hasSuffix("device-tokens/mint") {
                return .json(Self.mintJSON)
            }
            return .json(#"{"session":{"token":"fake-session"}}"#)
        }
    }

    @Test func runsTheFourCallsInOrderWithOriginAndNoBearer() async throws {
        let server = happyServer()
        let store = MemoryTokenStore()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: store.saveToken,
            makeSession: server.makeSession
        )

        try await signIn.run(deviceName: "iPhone")

        let requests = server.requests
        #expect(
            requests.map { "\($0.method) \($0.path)" } == [
                "GET /mc/api/auth/passkey/generate-authenticate-options",
                "POST /mc/api/auth/passkey/verify-authentication",
                "POST /mc/api/auth/device-tokens/mint",
            ]
        )
        for request in requests {
            #expect(request.header("Origin") == "https://dash.doublel.studio")
            #expect(request.header("Authorization") == nil)
            #expect(request.header("Accept") == "application/json")
        }
        #expect(requests[1].header("Content-Type") == "application/json")
        #expect(requests[2].header("Content-Type") == "application/json")
    }

    @Test func postsTheAssertionAndMintBodies() async throws {
        let server = happyServer()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: MemoryTokenStore().saveToken,
            makeSession: server.makeSession
        )

        try await signIn.run(deviceName: "My iPhone")

        let verify = try #require(server.requests[1].json?["response"] as? [String: Any])
        #expect(verify["id"] as? String == "AQID")
        #expect(verify["rawId"] as? String == "AQID")
        #expect(verify["type"] as? String == "public-key")

        let mint = server.requests[2].json
        #expect(mint?["name"] as? String == "My iPhone")
        #expect(mint?["platform"] as? String == "ios")
    }

    @Test func storesTheMintedToken() async throws {
        let server = happyServer()
        let store = MemoryTokenStore()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: store.saveToken,
            makeSession: server.makeSession
        )

        try await signIn.run(deviceName: "iPhone")

        #expect(try store.loadToken() == "dash_device_fake")
    }

    @Test(arguments: [200, 500])
    func revokesTheMintedTokenWhenItCannotBeSaved(signOutStatus: Int) async throws {
        let server = StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(Self.optionsJSON)
            }
            if request.path.hasSuffix("device-tokens/mint") {
                return .json(Self.mintJSON)
            }
            if request.path.hasSuffix("device-tokens/sign-out") {
                return .json("{}", status: signOutStatus)
            }
            return .json("{}")
        }
        let saveFailure = KeychainFailure(status: errSecMissingEntitlement)
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: { _ in throw saveFailure },
            makeSession: server.makeSession
        )

        await #expect(throws: saveFailure) {
            try await signIn.run(deviceName: "iPhone")
        }

        try #require(server.requests.count == 4)
        let revocation = server.requests[3]
        #expect(revocation.method == "POST")
        #expect(revocation.path == "/mc/api/auth/device-tokens/sign-out")
        #expect(revocation.header("Authorization") == "Bearer dash_device_fake")
        #expect(revocation.header("Content-Type") == "application/json")
        #expect(revocation.header("Origin") == nil)
        #expect(revocation.header("Cookie") == nil)
    }

    @Test func retriesOnceWhenTheChallengeIsGone() async throws {
        let attempts = Counter()
        let server = StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(Self.optionsJSON)
            }
            if request.path.hasSuffix("verify-authentication"), attempts.increment() == 1 {
                return .json(#"{"code":"CHALLENGE_NOT_FOUND","message":"gone"}"#, status: 400)
            }
            if request.path.hasSuffix("device-tokens/mint") {
                return .json(Self.mintJSON)
            }
            return .json("{}")
        }
        let store = MemoryTokenStore()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: store.saveToken,
            makeSession: server.makeSession
        )

        try await signIn.run(deviceName: "iPhone")

        #expect(server.requests.count == 5)
        #expect(try store.loadToken() == "dash_device_fake")
    }

    @Test func doesNotRetryTwice() async throws {
        let server = StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(Self.optionsJSON)
            }
            return .json(#"{"code":"CHALLENGE_NOT_FOUND"}"#, status: 400)
        }
        let store = MemoryTokenStore()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: store.saveToken,
            makeSession: server.makeSession
        )

        await #expect(throws: DashClientError.self) {
            try await signIn.run(deviceName: "iPhone")
        }
        #expect(server.requests.count == 4)
        #expect(try store.loadToken() == nil)
    }

    @Test func logsAnOriginRejectionThatFollowsTheRetry() async {
        let attempts = Counter()
        let server = StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(Self.optionsJSON)
            }
            if attempts.increment() == 1 {
                return .json(#"{"code":"CHALLENGE_NOT_FOUND"}"#, status: 400)
            }
            return .json(#"{"code":"ORIGIN_NOT_TRUSTED"}"#, status: 403)
        }
        let logged = CodeLog()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: MemoryTokenStore().saveToken,
            makeSession: server.makeSession,
            reportOriginRejection: { logged.append($0) }
        )

        await #expect(throws: DashClientError.self) {
            try await signIn.run(deviceName: "iPhone")
        }
        #expect(server.requests.count == 4)
        #expect(logged.codes == ["ORIGIN_NOT_TRUSTED"])
    }

    @Test func logsAnOriginRejectionOnTheFirstAttempt() async {
        let server = StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(Self.optionsJSON)
            }
            return .json(#"{"code":"INVALID_ORIGIN"}"#, status: 403)
        }
        let logged = CodeLog()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: MemoryTokenStore().saveToken,
            makeSession: server.makeSession,
            reportOriginRejection: { logged.append($0) }
        )

        await #expect(throws: DashClientError.self) {
            try await signIn.run(deviceName: "iPhone")
        }
        #expect(logged.codes == ["INVALID_ORIGIN"])
    }

    @Test func storesNothingWhenTheCeremonyIsCancelled() async throws {
        let server = happyServer()
        let store = MemoryTokenStore()
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(result: .failure(PasskeyCeremonyError.cancelled)),
            saveToken: store.saveToken,
            makeSession: server.makeSession
        )

        await #expect(throws: PasskeyCeremonyError.cancelled) {
            try await signIn.run(deviceName: "iPhone")
        }
        #expect(server.requests.count == 1)
        #expect(try store.loadToken() == nil)
    }

    @Test func unregisteredPasskeyHasItsOwnMessage() async {
        let server = StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(Self.optionsJSON)
            }
            return .json(#"{"code":"PASSKEY_NOT_FOUND","message":"no"}"#, status: 401)
        }
        let signIn = SignIn(
            ceremony: FakePasskeyCeremony(),
            saveToken: MemoryTokenStore().saveToken,
            makeSession: server.makeSession
        )

        do {
            try await signIn.run(deviceName: "iPhone")
            Issue.record("expected sign-in to fail")
        } catch {
            #expect(SignIn.message(for: error) == "This passkey isn't registered with Dash")
        }
    }

    @Test(arguments: [
        (1, "Too many attempts. Try again in 1 second."),
        (7, "Too many attempts. Try again in 7 seconds."),
        (nil, "Too many attempts."),
    ])
    func rateLimitMessageNamesTheWaitWhenTheServerDoes(retryAfterSeconds: Int?, message: String) {
        let error = DashClientError.server(
            .init(status: 429, code: nil, message: nil, retryAfterSeconds: retryAfterSeconds)
        )
        #expect(SignIn.message(for: error) == message)
    }

    @Test func originRejectionGetsAGenericMessage() {
        let error = DashClientError.server(
            .init(status: 403, code: "INVALID_ORIGIN", message: nil, retryAfterSeconds: nil)
        )
        #expect(SignIn.message(for: error) == "Sign-in didn't work. Try again.")
    }
}

nonisolated private final class Counter: Sendable {
    private let value = Mutex(0)

    func increment() -> Int {
        value.withLock {
            $0 += 1
            return $0
        }
    }
}

nonisolated private final class CodeLog: Sendable {
    private let stored = Mutex<[String]>([])

    var codes: [String] { stored.withLock { $0 } }

    func append(_ code: String) {
        stored.withLock { $0.append(code) }
    }
}
