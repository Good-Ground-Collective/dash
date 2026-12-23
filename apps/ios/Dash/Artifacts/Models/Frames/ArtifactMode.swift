import SwiftUI

/// Whether an artifact is drawn light or dark. The raw values are the ones the artifact origin accepts.
nonisolated enum ArtifactMode: String, Sendable {
    case light
    case dark

    init(_ colorScheme: ColorScheme) {
        self = colorScheme == .dark ? .dark : .light
    }
}
