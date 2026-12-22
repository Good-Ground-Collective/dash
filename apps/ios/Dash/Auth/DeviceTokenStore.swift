import Foundation
import Security

/** Where the phone keeps the device token that proves it is signed in. */
nonisolated protocol DeviceTokenStoring: Sendable {
    func loadToken() throws -> String?
    func saveToken(_ token: String) throws
    func deleteToken() throws
}

nonisolated struct KeychainFailure: Error, Equatable {
    let status: OSStatus
}

/**
 The device token as a generic password that stays readable after the first unlock, so notification
 actions can use it while the phone is locked. `ThisDeviceOnly` keeps it out of backups.
 */
nonisolated struct KeychainDeviceTokenStore: DeviceTokenStoring {
    static let productionService = "studio.doublel.dash.device-token"

    private let service: String
    private let account = "device-token"

    init(service: String = KeychainDeviceTokenStore.productionService) {
        self.service = service
    }

    func loadToken() throws -> String? {
        var query = identity
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound {
            return nil
        }
        guard status == errSecSuccess else {
            throw KeychainFailure(status: status)
        }
        guard let data = result as? Data else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    func saveToken(_ token: String) throws {
        try deleteToken()

        var item = identity
        item[kSecValueData as String] = Data(token.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly

        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else {
            throw KeychainFailure(status: status)
        }
    }

    func deleteToken() throws {
        let status = SecItemDelete(identity as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeychainFailure(status: status)
        }
    }

    private var identity: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }
}
