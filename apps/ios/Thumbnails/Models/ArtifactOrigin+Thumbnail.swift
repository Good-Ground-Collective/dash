import Foundation

/// A push can name any URL as its image, and that server can redirect anywhere, so both must stay on the
/// artifact origin.
nonisolated extension ArtifactOrigin {
    /// The thumbnail a push names under `image`, beside `aps`; `nil` when it names none, or one from
    /// somewhere else.
    func thumbnailURL(in userInfo: [AnyHashable: Any]) -> URL? {
        guard let image = userInfo["image"] as? String, let url = URL(string: image), serves(url) else {
            return nil
        }
        return url
    }
}
