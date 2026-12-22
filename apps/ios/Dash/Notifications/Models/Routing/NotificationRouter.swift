import Foundation
import Observation

/// What notifications ask of the screens: an item to show, and word that the inbox has changed.
@Observable
final class NotificationRouter {
    /// The tap still waiting for a screen to act on it.
    private(set) var openRequest: OpenItemRequest?
    /// How many notifications have arrived while the app was open.
    private(set) var arrivalCount = 0

    func open(itemId: UUID?) {
        openRequest = OpenItemRequest(itemId: itemId)
    }

    func finish(_ request: OpenItemRequest) {
        guard openRequest == request else { return }
        openRequest = nil
    }

    func noteArrival() {
        arrivalCount += 1
    }
}
