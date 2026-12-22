import Foundation

/// The site that serves artifacts, apart from Dash itself because what it serves is written by agents
/// and not trusted: a bare https origin.
nonisolated struct ArtifactOrigin: Hashable, Sendable {
    /// Where the build setting `DASH_ARTIFACT_ORIGIN` is written.
    private static let infoKey = "DashArtifactOrigin"

    /// The origin this build was made for. A build without a usable one is broken.
    static var configured: ArtifactOrigin {
        guard let origin = ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary) else {
            preconditionFailure("Info.plist must name a bare https origin under \(infoKey)")
        }
        return origin
    }

    let components: URLComponents

    init?(_ origin: String) {
        guard
            let components = URLComponents(string: origin),
            components.scheme == "https",
            components.host?.isEmpty == false,
            components.user == nil,
            components.password == nil,
            components.path.isEmpty,
            components.query == nil,
            components.fragment == nil
        else {
            return nil
        }
        self.components = components
    }

    init?(infoDictionary: [String: Any]?) {
        guard let origin = infoDictionary?[Self.infoKey] as? String else {
            return nil
        }
        self.init(origin)
    }
}
