import Foundation
import Testing

@testable import Dash

@Suite(.serialized)
struct KeychainDeviceTokenStoreTests {
    private func makeStore() -> KeychainDeviceTokenStore {
        KeychainDeviceTokenStore(service: "studio.doublel.dash.tests.\(UUID().uuidString)")
    }

    @Test func startsEmpty() throws {
        #expect(try makeStore().loadToken() == nil)
    }

    @Test func savesAndLoadsAToken() throws {
        let store = makeStore()
        defer { try? store.deleteToken() }

        try store.saveToken("fake-token-one")

        #expect(try store.loadToken() == "fake-token-one")
    }

    @Test func savingAgainReplacesTheToken() throws {
        let store = makeStore()
        defer { try? store.deleteToken() }

        try store.saveToken("fake-token-one")
        try store.saveToken("fake-token-two")

        #expect(try store.loadToken() == "fake-token-two")
    }

    @Test func deletesTheToken() throws {
        let store = makeStore()
        try store.saveToken("fake-token-one")

        try store.deleteToken()

        #expect(try store.loadToken() == nil)
    }

    @Test func deletingWhenEmptyIsNotAnError() throws {
        try makeStore().deleteToken()
    }
}
