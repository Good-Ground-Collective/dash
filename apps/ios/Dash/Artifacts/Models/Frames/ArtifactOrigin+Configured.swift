import Foundation

nonisolated extension ArtifactOrigin {
    /// The origin this build was made for. A build without a usable one is broken.
    static var configured: ArtifactOrigin {
        guard let origin = ArtifactOrigin(infoDictionary: Bundle.main.infoDictionary) else {
            preconditionFailure("Info.plist must name a bare https origin under \(infoKey)")
        }
        return origin
    }
}
