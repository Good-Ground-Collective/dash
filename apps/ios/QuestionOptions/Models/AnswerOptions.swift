import Foundation
import OSLog

/// The `answer` object beside `aps`: the one single-select question a push asks, and the option labels to
/// offer as buttons.
nonisolated struct AnswerOptions: Decodable, Equatable, Sendable {
    /// iOS shows no more than this many buttons on a notification.
    private static let supportedCount = 1...4

    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-actions")

    let questionId: UUID
    let labels: [String]

    private enum CodingKeys: String, CodingKey {
        case questionId
        case labels = "options"
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        questionId = try container.decode(UUID.self, forKey: .questionId)
        labels = try container.decode([String].self, forKey: .labels)
        guard Self.supportedCount.contains(labels.count) else {
            throw DecodingError.dataCorruptedError(
                forKey: .labels,
                in: container,
                debugDescription: "A notification offers one to four options"
            )
        }
    }

    /// `nil` when the push carries no `answer`, or one that cannot be offered as buttons.
    init?(userInfo: [AnyHashable: Any]) {
        guard let answer = userInfo["answer"], JSONSerialization.isValidJSONObject(answer) else {
            return nil
        }
        do {
            self = try JSONDecoder().decode(Self.self, from: JSONSerialization.data(withJSONObject: answer))
        } catch {
            Self.logger.error("Reading a push's options failed: \(String(describing: error), privacy: .private)")
            return nil
        }
    }
}
