import Foundation

/// Where the artifact origin serves one variant of an artifact version, drawn one way. The web app
/// builds the same address, so both show the same page.
nonisolated struct ArtifactFrameURL: Hashable, Sendable {
    /// What JavaScript's `encodeURIComponent` leaves as it is.
    private static let unescapedInPathSegment = CharacterSet(charactersIn: "-_.!~*'()")
        .union(CharacterSet(charactersIn: "a"..."z"))
        .union(CharacterSet(charactersIn: "A"..."Z"))
        .union(CharacterSet(charactersIn: "0"..."9"))

    private let origin: ArtifactOrigin
    private let versionId: UUID
    private let variantKey: String
    private let theme: ArtifactTheme
    private let mode: ArtifactMode
    /// The CSS pixel width the artifact is told it is shown at.
    private let width: Int

    init(
        origin: ArtifactOrigin,
        versionId: UUID,
        variantKey: String,
        theme: ArtifactTheme = .disciplined,
        mode: ArtifactMode,
        width: Int = 420
    ) {
        self.origin = origin
        self.versionId = versionId
        self.variantKey = variantKey
        self.theme = theme
        self.mode = mode
        self.width = width
    }

    /// The address for one load. The nonce tells that load apart from every other, so pass a new one
    /// each time.
    func url(nonce: UUID) -> URL {
        var components = origin.components
        components.percentEncodedPath = "/v/\(segment(versionId.uuidString.lowercased()))/\(segment(variantKey))"
        components.queryItems = [
            URLQueryItem(name: "theme", value: theme.rawValue),
            URLQueryItem(name: "mode", value: mode.rawValue),
            URLQueryItem(name: "width", value: String(width)),
            URLQueryItem(name: "nonce", value: nonce.uuidString.lowercased()),
        ]
        guard let url = components.url else {
            preconditionFailure("An artifact frame address is not a URL: \(components)")
        }
        return url
    }

    private func segment(_ value: String) -> String {
        guard let escaped = value.addingPercentEncoding(withAllowedCharacters: Self.unescapedInPathSegment) else {
            preconditionFailure("A path segment cannot be percent-encoded: \(value)")
        }
        return escaped
    }
}
