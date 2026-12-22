import Foundation

/// Passkey request options as Better Auth sends them. Binary fields are base64url.
nonisolated struct PasskeyRequestOptions: Decodable, Equatable {
    let challenge: String
    let allowCredentials: [Credential]?

    struct Credential: Decodable, Equatable {
        let id: String
    }

    /// Credential ids to restrict the prompt to, or nil when the options name none.
    var allowedCredentialIDs: [Data]? {
        guard let allowCredentials, !allowCredentials.isEmpty else {
            return nil
        }
        return allowCredentials.compactMap { Base64URL.decode($0.id) }
    }
}
