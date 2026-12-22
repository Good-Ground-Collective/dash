import Foundation
import OSLog

extension DashClient {
    private static let pushLogger = Logger(subsystem: "studio.doublel.dash", category: "push-registration")
    private static let pushRegistrationPath = "/api/push/apns"

    /// Stores where Apple delivers this phone's pushes, replacing what was stored before.
    func savePushRegistration(_ registration: ApnsRegistration) async throws {
        try await put(Self.pushRegistrationPath, body: registration)
    }

    /// Asks the server to stop pushing to this phone. A failure is only logged, so that it never holds
    /// up signing out.
    func removePushRegistration() async {
        do {
            try await delete(Self.pushRegistrationPath, signsOutOnUnauthorized: false)
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.pushLogger.error(
                "Removing the push registration failed: \(String(describing: error), privacy: .private)"
            )
        }
    }
}
