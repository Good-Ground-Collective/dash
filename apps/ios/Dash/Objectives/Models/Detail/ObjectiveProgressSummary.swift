import Foundation

/// How far along an objective is, as its header shows it. An initiative counts its epics' tickets rather than
/// its closed epics, and a percent set by hand stays as set.
nonisolated struct ObjectiveProgressSummary: Sendable, Equatable {
    let label: String
    /// Done, review, doing, then to do; stages with nothing in them are left out.
    let segments: [Segment]
    /// The segments that count tickets, so none for a percent set by hand.
    let countedSegments: [Segment]

    nonisolated struct Segment: Identifiable, Sendable, Equatable {
        let stage: Stage
        /// Zero for a percent set by hand, which counts no tickets.
        let count: Int
        let fraction: Double

        var id: Stage { stage }
    }

    nonisolated enum Stage: Sendable, Equatable {
        case done
        case review
        case doing
        case open
    }

    private struct Tally {
        var done = 0
        var review = 0
        var doing = 0
        var total = 0

        /// Sums the tracker counts, leaving out anything a tracker did not count.
        init(_ counted: [Dash.Progress]) {
            for case .tracker(let done, let review, let doing, let total) in counted {
                self.done += done
                self.review += review
                self.doing += doing
                self.total += total
            }
        }
    }

    /// Nil when nothing is tracked or set.
    init?(progress: Dash.Progress, epics: [EpicObjective]) {
        let tally = Tally(epics.isEmpty ? [progress] : epics.map(\.summary.progress))

        let display: ObjectiveProgressDisplay
        switch progress {
        case .manual(let percent):
            display = .percent(percent)
            segments = [Segment(stage: .done, count: 0, fraction: Double(percent) / 100)]
        case .tracker where tally.total > 0:
            display = .counted(done: tally.done, total: tally.total)
            segments = Self.segments(of: tally)
        case .tracker, .untracked, .unknown:
            return nil
        }

        label = display.text
        countedSegments = segments.filter { $0.count > 0 }
    }

    private static func segments(of tally: Tally) -> [Segment] {
        let stages: [(Stage, Int)] = [
            (.done, tally.done),
            (.review, tally.review),
            (.doing, tally.doing),
            (.open, tally.total - tally.done - tally.review - tally.doing),
        ]
        return stages.filter { $0.1 > 0 }.map { stage, count in
            Segment(stage: stage, count: count, fraction: Double(count) / Double(tally.total))
        }
    }
}
