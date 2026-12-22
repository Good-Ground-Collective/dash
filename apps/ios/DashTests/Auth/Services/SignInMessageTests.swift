import Testing

@testable import Dash

struct SignInMessageTests {
    @Test func unregisteredPasskeyHasItsOwnMessage() async {
        let server = StubServer { request in
            if request.path.hasSuffix("generate-authenticate-options") {
                return .json(SignInFixtures.optionsJSON)
            }
            return .json(#"{"code":"PASSKEY_NOT_FOUND","message":"no"}"#, status: 401)
        }
        let signIn = SignIn(
            authenticate: { _ in .stub },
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
            .init(status: 429, code: nil, message: nil, retryAfterSeconds: retryAfterSeconds, conflictBody: nil)
        )
        #expect(SignIn.message(for: error) == message)
    }

    @Test func originRejectionGetsAGenericMessage() {
        let error = DashClientError.server(
            .init(status: 403, code: "INVALID_ORIGIN", message: nil, retryAfterSeconds: nil, conflictBody: nil)
        )
        #expect(SignIn.message(for: error) == "Sign-in didn't work. Try again.")
    }
}
