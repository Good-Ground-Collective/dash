import Foundation

/// A watched workflow whose latest run on its default branch failed.
nonisolated struct MajorBreakNeedsYouItem: Decodable, Sendable, Equatable {
    let id: UUID
    let workflow: Workflow
    let openedAt: Date
    let resolvedAt: Date?

    nonisolated struct Workflow: Decodable, Sendable, Equatable {
        let repository: String
        let name: String
        let branch: String
        let runNumber: Int
        let runUrl: URL
    }
}
