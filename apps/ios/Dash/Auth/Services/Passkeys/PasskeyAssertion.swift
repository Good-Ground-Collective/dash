import Foundation

/// What the authenticator signed.
nonisolated struct PasskeyAssertion: Equatable {
    let credentialID: Data
    let clientDataJSON: Data
    let authenticatorData: Data
    let signature: Data
    let userHandle: Data?

    /// The body of `verify-authentication`, shaped like the browser's WebAuthn JSON.
    var verificationBody: VerificationBody {
        let id = Base64URL.encode(credentialID)
        return VerificationBody(
            response: .init(
                id: id,
                rawId: id,
                type: "public-key",
                response: .init(
                    clientDataJSON: Base64URL.encode(clientDataJSON),
                    authenticatorData: Base64URL.encode(authenticatorData),
                    signature: Base64URL.encode(signature),
                    userHandle: userHandle.map(Base64URL.encode)
                ),
                clientExtensionResults: .init(),
                authenticatorAttachment: "platform"
            )
        )
    }

    struct VerificationBody: Encodable {
        let response: Credential

        struct Credential: Encodable {
            let id: String
            let rawId: String
            let type: String
            let response: Signed
            let clientExtensionResults: Extensions
            let authenticatorAttachment: String
        }

        struct Signed: Encodable {
            let clientDataJSON: String
            let authenticatorData: String
            let signature: String
            let userHandle: String?
        }

        struct Extensions: Encodable {}
    }
}
