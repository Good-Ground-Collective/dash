import OSLog
import Observation
import Security

/// Whether this phone is signed in, which decides between the sign-in screen and Home.
@Observable
final class SignInState {
    enum Status: Equatable {
        /// The token is not read yet, because the phone has not been unlocked since it restarted.
        case unknown
        case signedIn
        case signedOut
        /// Reading the token failed for a reason that unlocking the phone will not clear. Signing in
        /// again is offered only once a retry has failed too.
        case unreadable(canSignInAgain: Bool)
    }

    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "sign-in-state")

    private(set) var status = Status.unknown
    private let loadToken: () throws -> String?

    init(loadToken: @escaping () throws -> String?) {
        self.loadToken = loadToken
        readTokenIfUnknown()
    }

    /// Reads the stored token again if no read has settled the status yet.
    ///
    /// A failed read never reports the phone signed out, so a phone that may hold a token is not
    /// asked to sign in and mint a second one unless the person chooses to.
    func readTokenIfUnknown() {
        guard status == .unknown else {
            return
        }
        readToken(statusIfUnreadable: .unreadable(canSignInAgain: false))
    }

    /// Reads the stored token again because the person asked to, after it could not be read.
    func retryReadingToken() {
        guard case .unreadable = status else {
            return
        }
        readToken(statusIfUnreadable: .unreadable(canSignInAgain: true))
    }

    private func readToken(statusIfUnreadable: Status) {
        do {
            status = try loadToken() == nil ? .signedOut : .signedIn
        } catch {
            Self.logger.error("Reading the device token failed: \(String(describing: error), privacy: .public)")
            let isPhoneLocked = error as? KeychainFailure == KeychainFailure(status: errSecInteractionNotAllowed)
            status = isPhoneLocked ? .unknown : statusIfUnreadable
        }
    }

    func markSignedIn() {
        status = .signedIn
    }

    func markSignedOut() {
        status = .signedOut
    }
}
