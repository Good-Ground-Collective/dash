import Foundation

nonisolated extension Error {
    /// Whether the work was called off rather than failed. `URLSession` reports that as its own
    /// `URLError`, not as a `CancellationError`.
    var isCancellation: Bool {
        self is CancellationError || (self as? URLError)?.code == .cancelled
    }
}
