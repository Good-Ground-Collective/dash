import Foundation

/// Where artifacts and their thumbnails are served from: an HTTPS scheme, host and port, apart from Dash
/// itself because what it serves is written by agents and not trusted.
nonisolated struct ArtifactOrigin: Hashable, Sendable {
    /// Where the build setting `DASH_ARTIFACT_ORIGIN` is written.
    static let infoKey = "DashArtifactOrigin"

    private static let httpsPort = 443

    private let host: String
    private let port: Int

    /// The base of every address on the origin.
    var components: URLComponents {
        var components = URLComponents()
        components.scheme = "https"
        components.host = host
        components.port = port == Self.httpsPort ? nil : port
        return components
    }

    /// Reads a bare origin: one naming a user, path, query or fragment is refused.
    init?(infoDictionary: [String: Any]?) {
        guard
            let origin = infoDictionary?[Self.infoKey] as? String,
            let components = URLComponents(string: origin),
            components.user == nil,
            components.password == nil,
            components.path.isEmpty,
            components.query == nil,
            components.fragment == nil,
            let url = components.url
        else {
            return nil
        }
        self.init(url: url)
    }

    private init?(url: URL) {
        guard url.scheme?.lowercased() == "https", let host = url.host(), !host.isEmpty else {
            return nil
        }
        self.host = host.lowercased()
        self.port = url.port ?? Self.httpsPort
    }

    func serves(_ url: URL) -> Bool {
        ArtifactOrigin(url: url) == self
    }
}
