import Foundation
import Observation

/** Whether this phone is signed in, which decides between the sign-in screen and Home. */
@Observable
final class AuthSession {
    private(set) var isSignedIn: Bool
    private let store: any DeviceTokenStoring

    init(store: any DeviceTokenStoring) {
        self.store = store
        self.isSignedIn = ((try? store.loadToken()) ?? nil) != nil
    }

    func markSignedIn() {
        isSignedIn = true
    }

    func markSignedOut() {
        isSignedIn = false
    }
}
