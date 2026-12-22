/// Why a build's provisioning profile does not say which APNs environment it was signed for.
nonisolated enum ProvisioningProfileError: Error, Equatable {
    case noPropertyList
    case noApnsEnvironment
    case unknownApnsEnvironment(String)
}
