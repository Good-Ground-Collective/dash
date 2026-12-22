import Foundation

/// Where artifacts and their thumbnails are served from. A push can name any URL as its image, so the
/// URL it names must be an HTTPS URL on this host.
nonisolated struct ArtifactOrigin: Equatable, Sendable {
    static let infoKey = "DashArtifactOrigin"

    private let host: String

    init?(infoDictionary: [String: Any]?) {
        guard let origin = infoDictionary?[Self.infoKey] as? String, let host = URL(string: origin)?.host() else {
            return nil
        }
        self.host = host.lowercased()
    }

    /// The thumbnail a push names under `image`, beside `aps`; `nil` when it names none, or one from
    /// somewhere else.
    func thumbnailURL(in userInfo: [AnyHashable: Any]) -> URL? {
        guard let image = userInfo["image"] as? String,
            let url = URL(string: image),
            url.scheme?.lowercased() == "https",
            url.host()?.lowercased() == host
        else {
            return nil
        }
        return url
    }
}
