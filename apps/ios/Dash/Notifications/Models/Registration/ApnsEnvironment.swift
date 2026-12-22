import Foundation

/// The Apple push service that issues this build's device tokens. Signing decides it, through the
/// `aps-environment` entitlement of the provisioning profile the build ships with, so a Release build
/// signed for development is still `sandbox`.
nonisolated enum ApnsEnvironment: String, Encodable, Sendable {
    case sandbox
    case production

    /// The environment of a signed device build, read from the profile embedded in it. A build without
    /// one came from TestFlight or the App Store, which only ever use `production`.
    ///
    /// - Parameter provisioningProfile: The bytes of `embedded.mobileprovision`, a signed envelope around
    ///   an XML property list, or `nil` when the build has none.
    /// - Throws: When there is a profile but it does not say which environment it was signed for.
    init(provisioningProfile: Data?) throws {
        guard let provisioningProfile else {
            self = .production
            return
        }
        guard
            let start = provisioningProfile.range(of: Data("<?xml".utf8)),
            let end = provisioningProfile.range(
                of: Data("</plist>".utf8),
                in: start.upperBound..<provisioningProfile.endIndex
            )
        else {
            throw ProvisioningProfileError.noPropertyList
        }

        let propertyList = try PropertyListSerialization.propertyList(
            from: provisioningProfile[start.lowerBound..<end.upperBound],
            format: nil
        )
        guard
            let profile = propertyList as? [String: Any],
            let entitlements = profile["Entitlements"] as? [String: Any],
            let entitlement = entitlements["aps-environment"] as? String
        else {
            throw ProvisioningProfileError.noApnsEnvironment
        }

        switch entitlement {
        case "development": self = .sandbox
        case "production": self = .production
        default: throw ProvisioningProfileError.unknownApnsEnvironment(entitlement)
        }
    }

    /// The environment of the running build. The simulator is never signed with a profile, and Apple
    /// issues its device tokens from `sandbox`.
    static func ofRunningBuild() throws -> ApnsEnvironment {
        #if targetEnvironment(simulator)
            return .sandbox
        #else
            let profile = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision")
            return try ApnsEnvironment(provisioningProfile: profile.map { try Data(contentsOf: $0) })
        #endif
    }
}
