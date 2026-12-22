import Foundation

/// An artifact an open question is about, as its newest accepted version shows it.
nonisolated struct NeedsYouAskArtifact: Decodable, Sendable, Equatable {
    let artifactId: UUID
    let versionId: UUID
    let title: String
    let kind: String
    let widths: [String]
    let version: Int
    let versions: Int
    let openComments: Int
    let history: [NeedsYouArtifactVersion]
    let variants: [NeedsYouArtifactVariant]
}

/// An accepted version and the variants it offered.
nonisolated struct NeedsYouArtifactVersion: Decodable, Sendable, Equatable {
    let version: Int
    let versionId: UUID
    let variants: [NeedsYouArtifactVersionVariant]
}

nonisolated struct NeedsYouArtifactVersionVariant: Decodable, Sendable, Equatable {
    let key: String
    let label: String
    let description: String?
}

/// A variant of the newest version, with the thumbnail rendered at each width.
nonisolated struct NeedsYouArtifactVariant: Decodable, Sendable, Equatable {
    let key: String
    let label: String
    let description: String?
    let thumbnails: NeedsYouArtifactThumbnails
}

/// A width with no render yet is absent.
nonisolated struct NeedsYouArtifactThumbnails: Decodable, Sendable, Equatable {
    let compact: String?
    let wide: String?
}
