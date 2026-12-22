import Security

nonisolated struct KeychainFailure: Error, Equatable {
    let status: OSStatus
}
