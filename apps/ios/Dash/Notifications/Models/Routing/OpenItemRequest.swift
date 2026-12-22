import Foundation

/// One tap asking to see an item. Two taps on the same item are two requests.
nonisolated struct OpenItemRequest: Equatable, Sendable {
    let id = UUID()
    let itemId: UUID?
}
