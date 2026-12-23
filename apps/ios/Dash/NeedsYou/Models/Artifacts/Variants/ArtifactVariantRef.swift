import Foundation

/// One variant of one artifact.
nonisolated struct ArtifactVariantRef: Hashable, Identifiable, Sendable {
    let artifactId: UUID
    let key: String

    var id: Self { self }
}
