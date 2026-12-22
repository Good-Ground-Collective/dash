import Security
import Testing

@testable import Dash

struct SignInStateTests {
    @Test func aStoredTokenStartsSignedIn() {
        let state = SignInState(loadToken: MemoryTokenStore(token: "fake-token").loadToken)

        #expect(state.status == .signedIn)
    }

    @Test func anEmptyStoreStartsSignedOut() {
        let state = SignInState(loadToken: MemoryTokenStore().loadToken)

        #expect(state.status == .signedOut)
    }

    @Test func aFailedReadStaysUnknownUntilALaterReadFindsTheToken() {
        var isLocked = true
        let state = SignInState(loadToken: {
            if isLocked {
                throw KeychainFailure(status: errSecInteractionNotAllowed)
            }
            return "fake-token"
        })
        #expect(state.status == .unknown)

        state.readTokenIfUnknown()
        #expect(state.status == .unknown)

        isLocked = false
        state.readTokenIfUnknown()
        #expect(state.status == .signedIn)
    }
}
