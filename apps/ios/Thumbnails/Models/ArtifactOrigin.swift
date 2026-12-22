import Foundation

/// Where artifacts and their thumbnails are served from: an HTTPS scheme, host and port. A push can name
/// any URL as its image, and that server can redirect anywhere, so both must stay here.
nonisolated struct ArtifactOrigin: Equatable, Sendable {
    static let infoKey = "DashArtifactOrigin"

    private static let httpsPort = 443

    private let host: String
    private let port: Int

    init?(infoDictionary: [String: Any]?) {
        guard let origin = infoDictionary?[Self.infoKey] as? String, let url = URL(string: origin) else {
            return nil
        }
        self.init(url: url)
    }

    private init?(url: URL) {
        guard url.scheme?.lowercased() == "https", let host = url.host() else {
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
