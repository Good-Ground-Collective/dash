import Foundation
import OSLog

/**
 Signs the phone in with the owner's passkey and leaves a device token in the Keychain. Options,
 verification and the mint all run on one ephemeral session, because the sign-in cookies live only
 there. The session is discarded afterwards, so no cookie outlives the mint.
 */
final class SignIn {
    private let baseURL: URL
    private let ceremony: any PasskeyCeremony
    private let tokenStore: any DeviceTokenStoring
    private let makeSession: () -> URLSession
    private let reportOriginRejection: (String) -> Void

    init(
        baseURL: URL = DashClient.productionBaseURL,
        ceremony: any PasskeyCeremony,
        tokenStore: any DeviceTokenStoring,
        makeSession: @escaping () -> URLSession = { URLSession(configuration: .ephemeral) },
        reportOriginRejection: @escaping (String) -> Void = { code in
            Logger(subsystem: "studio.doublel.dash", category: "sign-in")
                .error("Mission Control rejected the sign-in origin: \(code, privacy: .public)")
        }
    ) {
        self.baseURL = baseURL
        self.ceremony = ceremony
        self.tokenStore = tokenStore
        self.makeSession = makeSession
        self.reportOriginRejection = reportOriginRejection
    }

    /** Runs the whole sign-in. A challenge that went missing is retried once from the start. */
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

    /** What to tell the person when sign-in fails. */
    static func message(for error: Error) -> String {
        guard let error = error as? DashClientError else {
            return "Sign-in didn't work. Try again."
        }
        if error.code == "PASSKEY_NOT_FOUND" {
            return "This passkey isn't registered with Dash"
        }
        if error.isRateLimited {
            let wait = error.retryAfterSeconds.map { " Try again in \($0) seconds." } ?? ""
            return "Too many attempts." + wait
        }
        return "Sign-in didn't work. Try again."
    }

    private func attempt(deviceName: String) async throws {
        let session = makeSession()
        defer { session.finishTasksAndInvalidate() }

        let optionsData = try await DashClient.send(
            cookieRequest(method: "GET", path: "/api/auth/passkey/generate-authenticate-options", body: nil),
            using: session
        )
        let options = try DashClient.decode(PasskeyRequestOptions.self, from: optionsData)

        let assertion = try await ceremony.authenticate(options: options)

        _ = try await DashClient.send(
            cookieRequest(
                method: "POST",
                path: "/api/auth/passkey/verify-authentication",
                body: JSONEncoder().encode(assertion.verificationBody)
            ),
            using: session
        )

        let mintData = try await DashClient.send(
            cookieRequest(
                method: "POST",
                path: "/api/auth/device-tokens/mint",
                body: JSONEncoder().encode(MintRequest(name: deviceName, platform: "ios"))
            ),
            using: session
        )
        let minted = try DashClient.decode(MintResponse.self, from: mintData)

        try tokenStore.saveToken(minted.token)
    }

    private func cookieRequest(method: String, path: String, body: Data?) -> URLRequest {
        DashClient.makeRequest(
            baseURL: baseURL,
            method: method,
            path: path,
            body: body,
            origin: DashClient.webOrigin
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
