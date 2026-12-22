/// The Apple push service that issues this build's device tokens: `sandbox` for Debug builds,
/// `production` for Release builds, which includes TestFlight.
nonisolated enum ApnsEnvironment: String, Encodable, Sendable {
    case sandbox
    case production

    /// Where the build setting `DASH_APNS_ENVIRONMENT` is written.
    private static let infoKey = "DashAPNsEnvironment"

    init?(infoDictionary: [String: Any]?) {
        guard let name = infoDictionary?[Self.infoKey] as? String else {
            return nil
        }
        self.init(rawValue: name)
    }
}
