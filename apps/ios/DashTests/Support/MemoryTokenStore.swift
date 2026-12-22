import Synchronization

/// A device token held in memory, standing in for the Keychain.
nonisolated final class MemoryTokenStore: Sendable {
    private let token: Mutex<String?>

    init(token: String? = nil) {
        self.token = Mutex(token)
    }

    func loadToken() throws -> String? {
        token.withLock { $0 }
    }

    func saveToken(_ newToken: String) throws {
        token.withLock { $0 = newToken }
    }

    func deleteToken() throws {
        token.withLock { $0 = nil }
    }
}
