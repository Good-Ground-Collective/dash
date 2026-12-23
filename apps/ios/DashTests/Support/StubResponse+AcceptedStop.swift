extension StubResponse {
    /// Mission Control taking a stop.
    nonisolated static let acceptedStop = StubResponse.json(
        #"{"stop":{"id":"5f0c7a52-1d3e-4b8a-9c61-0a2b3c4d5e6f","requestedAt":"2026-11-26T12:00:00.000Z"}}"#,
        status: 202
    )
}
