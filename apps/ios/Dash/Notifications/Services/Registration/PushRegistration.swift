import Foundation
import OSLog
import UserNotifications

/// Gets this phone registered for pushes. It runs on every launch, because Apple says never to cache a
/// device token, and so a registration that failed to save is sent again the next time.
struct PushRegistration {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "push-registration")

    let client: DashClient
    let environment: ApnsEnvironment
    let requestAuthorization: (UNAuthorizationOptions) async throws -> Bool
    let registerForRemoteNotifications: () -> Void

    /// Asks to notify, which iOS only puts to the person once, and asks Apple for a device token when
    /// that is allowed.
    func start() async {
        do {
            guard try await requestAuthorization([.alert, .sound, .badge]) else { return }
            registerForRemoteNotifications()
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Asking to notify failed: \(String(describing: error), privacy: .private)")
        }
    }

    func save(deviceToken: Data) async {
        do {
            try await client.savePushRegistration(
                ApnsRegistration(deviceToken: deviceToken, environment: environment)
            )
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Saving the push registration failed: \(String(describing: error), privacy: .private)")
        }
    }
}
