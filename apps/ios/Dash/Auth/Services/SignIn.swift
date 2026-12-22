import Foundation
import OSLog

/// Signs the phone in with the owner's passkey and leaves a device token in the Keychain. Options,
/// verification and the mint all run on one ephemeral session, because the sign-in cookies live only
/// there. The session is discarded afterwards, so no cookie outlives the mint.
final class SignIn {
    nonisolated private static let logger = Logger(subsystem: "studio.doublel.dash", category: "sign-in")

    private let baseURL: URL
    private let authenticate: (PasskeyRequestOptions) async throws -> PasskeyAssertion
    private let saveToken: (String) throws -> Void
    private let makeSession: () -> URLSession
    private let reportOriginRejection: (String) -> Void

    init(
        baseURL: URL = DashTransport.productionBaseURL,
        authenticate: @escaping (PasskeyRequestOptions) async throws -> PasskeyAssertion,
        saveToken: @escaping (String) throws -> Void,
        makeSession: @escaping () -> URLSession = { URLSession(configuration: .ephemeral) },
        reportOriginRejection: @escaping (String) -> Void = SignIn.logOriginRejection
    ) {
        self.baseURL = baseURL
        self.authenticate = authenticate
        self.saveToken = saveToken
        self.makeSession = makeSession
        self.reportOriginRejection = reportOriginRejection
    }

    /// The default report of a rejected origin. A rejection means the app and Mission Control disagree
    /// about where sign-in comes from, so the code is logged publicly to be readable from a device.
    nonisolated static func logOriginRejection(_ code: String) {
        logger.error("Mission Control rejected the sign-in origin: \(code, privacy: .public)")
    }

    /// Runs the whole sign-in. A challenge that went missing is retried once from the start.
    func run(deviceName: String) async throws {
        do {
            try await attemptRetryingLostChallenge(deviceName: deviceName)
        } catch let error as DashClientError {
            logIfUnexpectedOriginRejection(error)
            throw error
        }
    }

    private func attemptRetryingLostChallenge(deviceName: String) async throws {
        do {
            try await attempt(deviceName: deviceName)
        } catch let error as DashClientError where error.code == "CHALLENGE_NOT_FOUND" {
            try await attempt(deviceName: deviceName)
        }
    }

    /// What to tell the person when sign-in fails.
    static func message(for error: Error) -> String {
        let generic = String(localized: "Sign-in didn't work. Try again.")
        guard let error = error as? DashClientError else {
            return generic
        }
        if error.code == "PASSKEY_NOT_FOUND" {
            return String(localized: "This passkey isn't registered with Dash")
        }
        guard error.isRateLimited else {
            return generic
        }
        if let seconds = error.retryAfterSeconds {
            let wait = Duration.seconds(seconds).formatted(.units(allowed: [.seconds], width: .wide))
            return String(localized: "Too many attempts. Try again in \(wait).")
        }
        return String(localized: "Too many attempts.")
    }

    private func attempt(deviceName: String) async throws {
        let session = makeSession()
        defer { session.finishTasksAndInvalidate() }

        let optionsData = try await DashTransport.send(
            cookieRequest(method: "GET", path: "/api/auth/passkey/generate-authenticate-options", body: nil),
            using: session
        )
        let options = try DashTransport.decode(PasskeyRequestOptions.self, from: optionsData)

        let assertion = try await authenticate(options)

        _ = try await DashTransport.send(
            cookieRequest(
                method: "POST",
                path: "/api/auth/passkey/verify-authentication",
                body: JSONEncoder().encode(assertion.verificationBody)
            ),
            using: session
        )

        let mintData = try await DashTransport.send(
            cookieRequest(
                method: "POST",
                path: "/api/auth/device-tokens/mint",
                body: JSONEncoder().encode(MintRequest(name: deviceName, platform: "ios"))
            ),
            using: session
        )
        let minted = try DashTransport.decode(MintResponse.self, from: mintData)

        try await saveOrRevoke(minted.token, using: session)
    }

    /// Stores the minted token. A token this phone cannot keep is revoked, so the server is not left
    /// with a device that nothing holds.
    private func saveOrRevoke(_ token: String, using session: URLSession) async throws {
        do {
            try saveToken(token)
        } catch {
            await revoke(token, using: session)
            throw error
        }
    }

    private func revoke(_ token: String, using session: URLSession) async {
        let request = DashTransport.makeRequest(
            baseURL: baseURL,
            method: "POST",
            path: DashTransport.signOutPath,
            body: Data("{}".utf8),
            bearer: token
        )
        do {
            _ = try await DashTransport.send(request, using: session)
        } catch {
            Self.logger.error(
                "Revoking the unsaved device token failed: \(String(describing: error), privacy: .private)"
            )
        }
    }

    private func cookieRequest(method: String, path: String, body: Data?) -> URLRequest {
        DashTransport.makeRequest(
            baseURL: baseURL,
            method: method,
            path: path,
            body: body,
            origin: DashTransport.webOrigin
        )
    }

    private func logIfUnexpectedOriginRejection(_ error: DashClientError) {
        if let code = error.code, code == "INVALID_ORIGIN" || code == "ORIGIN_NOT_TRUSTED" {
            reportOriginRejection(code)
        }
    }

    private struct MintRequest: Encodable {
        let name: String
        let platform: String
    }

    private struct MintResponse: Decodable {
        let token: String
    }
}
