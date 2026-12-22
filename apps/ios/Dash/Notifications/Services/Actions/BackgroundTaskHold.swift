import UIKit

/// Time iOS grants to finish work after the app leaves the screen.
final class BackgroundTaskHold {
    private var identifier = UIBackgroundTaskIdentifier.invalid

    init() {
        identifier = UIApplication.shared.beginBackgroundTask { [weak self] in
            self?.release()
        }
    }

    func release() {
        guard identifier != .invalid else { return }
        UIApplication.shared.endBackgroundTask(identifier)
        identifier = .invalid
    }
}
