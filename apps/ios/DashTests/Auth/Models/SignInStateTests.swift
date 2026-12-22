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

    @Test func aReadThatUnlockingCannotFixIsUnreadable() {
        let state = SignInState(loadToken: { throw KeychainFailure(status: errSecMissingEntitlement) })
        #expect(state.status == .unreadable(canSignInAgain: false))

        state.readTokenIfUnknown()
        #expect(state.status == .unreadable(canSignInAgain: false))
    }

    @Test(arguments: ["fake-token", nil])
    func aSuccessfulRetryFollowsTheStoredToken(storedToken: String?) {
        var isBroken = true
        let state = SignInState(loadToken: {
            if isBroken {
                throw KeychainFailure(status: errSecMissingEntitlement)
            }
            return storedToken
        })

        isBroken = false
        state.retryReadingToken()

        #expect(state.status == (storedToken == nil ? .signedOut : .signedIn))
    }

    @Test func aFailedRetryOffersSigningInAgain() {
        let state = SignInState(loadToken: { throw KeychainFailure(status: errSecMissingEntitlement) })

        state.retryReadingToken()
        #expect(state.status == .unreadable(canSignInAgain: true))

        state.markSignedOut()
        #expect(state.status == .signedOut)
    }
}
