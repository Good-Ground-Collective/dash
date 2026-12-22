import AuthenticationServices
import UIKit

/// The system passkey sheet for `dash.doublel.studio`, presented over the key window.
final class PlatformPasskeyCeremony: NSObject, PasskeyCeremony {
    private static let relyingPartyIdentifier = "dash.doublel.studio"

    private var continuation: CheckedContinuation<PasskeyAssertion, Error>?
    private var controller: ASAuthorizationController?
    private var presentation: WindowPresentation?

    func authenticate(options: PasskeyRequestOptions) async throws -> PasskeyAssertion {
        guard let challenge = Base64URL.decode(options.challenge), let window = Self.presentingWindow() else {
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
        let presentation = WindowPresentation(window: window)
        controller.delegate = self
        controller.presentationContextProvider = presentation
        self.controller = controller
        self.presentation = presentation

        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            controller.performRequests()
        }
    }

    private static func presentingWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap(\.windows)
        return windows.first(where: \.isKeyWindow) ?? windows.first
    }

    private func finish(with result: Result<PasskeyAssertion, Error>) {
        continuation?.resume(with: result)
        continuation = nil
        controller = nil
        presentation = nil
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

/// Anchors the passkey sheet to the window chosen when the ceremony started.
private final class WindowPresentation: NSObject, ASAuthorizationControllerPresentationContextProviding {
    private let window: UIWindow

    init(window: UIWindow) {
        self.window = window
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        window
    }
}
