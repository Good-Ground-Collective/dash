/// The passkey prompt. A fake stands in for it in unit tests.
protocol PasskeyCeremony {
    func authenticate(options: PasskeyRequestOptions) async throws -> PasskeyAssertion
}
