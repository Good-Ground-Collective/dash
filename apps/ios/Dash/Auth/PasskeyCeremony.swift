import AuthenticationServices
import UIKit

/** Passkey request options as Better Auth sends them. Binary fields are base64url. */
nonisolated struct PasskeyRequestOptions: Decodable, Equatable {
    let challenge: String
    let allowCredentials: [Credential]?

    struct Credential: Decodable, Equatable {
        let id: String
    }

    /** Credential ids to restrict the prompt to, or nil when the options name none. */
    var allowedCredentialIDs: [Data]? {
        guard let allowCredentials, !allowCredentials.isEmpty else {
            return nil
        }
        return allowCredentials.compactMap { Base64URL.decode($0.id) }
    }
}

/** What the authenticator signed. */
nonisolated struct PasskeyAssertion: Equatable {
    let credentialID: Data
    let clientDataJSON: Data
    let authenticatorData: Data
    let signature: Data
    let userHandle: Data?

    /** The body of `verify-authentication`, shaped like the browser's WebAuthn JSON. */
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

nonisolated enum PasskeyCeremonyError: Error, Equatable {
    /** The person dismissed the passkey prompt. */
    case cancelled
    case failed
}

/** The passkey prompt. A fake stands in for it in unit tests. */
protocol PasskeyCeremony {
    func authenticate(options: PasskeyRequestOptions) async throws -> PasskeyAssertion
}

/** The system passkey sheet for `dash.doublel.studio`, presented over the key window. */
final class PlatformPasskeyCeremony: NSObject, PasskeyCeremony {
    static let relyingPartyIdentifier = "dash.doublel.studio"

    private var continuation: CheckedContinuation<PasskeyAssertion, Error>?
    private var controller: ASAuthorizationController?

    func authenticate(options: PasskeyRequestOptions) async throws -> PasskeyAssertion {
        guard let challenge = Base64URL.decode(options.challenge) else {
            throw PasskeyCeremonyError.failed
        }

        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
            relyingPartyIdentifier: Self.relyingPartyIdentifier
        )
        let request = provider.createCredentialAssertionRequest(challenge: challenge)
        request.userVerificationPreference = .required
        if let ids = options.allowedCredentialIDs {
            request.allowedCredentials = ids.map {
                ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0)
            }
        }

        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        self.controller = controller

        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            controller.performRequests()
        }
    }

    private func finish(with result: Result<PasskeyAssertion, Error>) {
        continuation?.resume(with: result)
        continuation = nil
        controller = nil
    }
}

extension PlatformPasskeyCeremony: ASAuthorizationControllerDelegate {
    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        guard let credential = authorization.credential as? ASAuthorizationPlatformPublicKeyCredentialAssertion else {
            finish(with: .failure(PasskeyCeremonyError.failed))
            return
        }
        finish(
            with: .success(
                PasskeyAssertion(
                    credentialID: credential.credentialID,
                    clientDataJSON: credential.rawClientDataJSON,
                    authenticatorData: credential.rawAuthenticatorData,
                    signature: credential.signature,
                    userHandle: credential.userID
                )
            )
        )
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        if (error as? ASAuthorizationError)?.code == .canceled {
            finish(with: .failure(PasskeyCeremonyError.cancelled))
        } else {
            finish(with: .failure(PasskeyCeremonyError.failed))
        }
    }
}

extension PlatformPasskeyCeremony: ASAuthorizationControllerPresentationContextProviding {
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap(\.windows)
        return windows.first(where: \.isKeyWindow) ?? windows.first ?? UIWindow(windowScene: scenes[0])
    }
}
