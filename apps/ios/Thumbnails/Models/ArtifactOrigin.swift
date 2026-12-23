import Foundation

/// Where artifacts and their thumbnails are served from: an HTTPS scheme, host and port, apart from Dash
/// itself because what it serves is written by agents and not trusted. A push can name any URL as its image,
/// and that server can redirect anywhere, so both must stay here.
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

    /// The thumbnail a push names under `image`, beside `aps`; `nil` when it names none, or one from
    /// somewhere else.
    func thumbnailURL(in userInfo: [AnyHashable: Any]) -> URL? {
        guard let image = userInfo["image"] as? String, let url = URL(string: image), serves(url) else {
            return nil
        }
        return url
    }
}
