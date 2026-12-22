import Foundation

@testable import Dash

/// A passkey ceremony that answers with a fixed result instead of asking the person.
struct FakePasskeyCeremony: PasskeyCeremony {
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
