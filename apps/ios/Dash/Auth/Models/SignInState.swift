import OSLog
import Observation

/// Whether this phone is signed in, which decides between the sign-in screen and Home.
@Observable
final class SignInState {
    enum Status: Equatable {
        /// The token could not be read, for instance before the first unlock after a restart.
        case unknown
        case signedIn
        case signedOut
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
    /// A failed read leaves the status unknown, so a phone that may hold a token is never asked to
    /// sign in and mint a second one.
    func readTokenIfUnknown() {
        guard status == .unknown else {
            return
        }
        do {
            status = try loadToken() == nil ? .signedOut : .signedIn
        } catch {
            Self.logger.error("Reading the device token failed: \(String(describing: error), privacy: .public)")
        }
    }

    func markSignedIn() {
        status = .signedIn
    }

    func markSignedOut() {
        status = .signedOut
    }
}
