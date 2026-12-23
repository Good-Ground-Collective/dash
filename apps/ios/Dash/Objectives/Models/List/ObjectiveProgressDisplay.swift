import Foundation

/// How a row shows progress. An objective with nothing to count shows none.
nonisolated enum ObjectiveProgressDisplay: Equatable, Sendable {
    /// Counted by the tracker, drawn as a bar.
    case counted(done: Int, total: Int)
    /// Set by hand in Dash.
    case percent(Int)

    init?(_ progress: Progress) {
        switch progress {
        case .tracker(let done, _, _, let total) where total > 0:
            self = .counted(done: done, total: total)
        case .manual(let percent):
            self = .percent(percent)
        case .tracker, .untracked, .unknown:
            return nil
        }
    }

    var text: String {
        switch self {
        case .counted(let done, let total):
            String(localized: "\(done) of \(total) done")
        case .percent(let percent):
            percent.formatted(.percent)
        }
    }
}
