import Foundation

@testable import Dash

extension PasskeyAssertion {
    /// A fixed assertion for tests that sign in without asking the person.
    static let stub = PasskeyAssertion(
        credentialID: Data([1, 2, 3]),
        clientDataJSON: Data("client".utf8),
        authenticatorData: Data([4]),
        signature: Data([5]),
        userHandle: Data([6])
    )
}
