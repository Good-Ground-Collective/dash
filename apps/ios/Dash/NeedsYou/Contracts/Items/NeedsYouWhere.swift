import Foundation

/// Where the item's agent is running.
nonisolated struct NeedsYouWhere: Decodable, Sendable, Equatable {
    let harness: String
    let machine: String?
    let benchId: String?
    let reporterName: String
    let hue: String
}
