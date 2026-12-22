import Foundation
import OSLog

/// The silent push that names the delivered notifications to remove, under `clear` beside `aps`.
nonisolated struct ClearPush: Decodable, Equatable, Sendable {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-clearing")

    private let clear: [String]?

    /// The notification identifiers the push names; `nil` when it is not a clear push or cannot be read.
    static func identifiers(in userInfo: [AnyHashable: Any]) -> [String]? {
        do {
            return try JSONDecoder().decode(ClearPush.self, fromUserInfo: userInfo).clear
        } catch {
            logger.error("Reading a silent push failed: \(String(describing: error), privacy: .private)")
            return nil
        }
    }
}
