import Foundation

/// An artifact an agent made for the person without asking anything about it.
nonisolated struct ArtifactToLookAtNeedsYouItem: Decodable, Sendable, Equatable {
    let id: UUID
    let artifactId: UUID
    let title: String
    let thumbnailUrl: String?
    let agentName: String
    let openedAt: Date
    let resolvedAt: Date?
}
