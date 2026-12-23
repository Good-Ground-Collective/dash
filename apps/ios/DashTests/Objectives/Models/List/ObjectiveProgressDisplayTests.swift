import Testing

@testable import Dash

struct ObjectiveProgressDisplayTests {
    @Test(arguments: [
        (Dash.Progress.manual(percent: 40), "40%"),
        (.tracker(done: 1, review: 0, doing: 0, total: 3), "1 of 3 done"),
    ])
    func wordsWhatItCounts(progress: Dash.Progress, text: String) {
        #expect(ObjectiveProgressDisplay(progress)?.text == text)
    }

    @Test(arguments: [Dash.Progress.unknown, .tracker(done: 0, review: 0, doing: 0, total: 0)])
    func showsNoProgressItCannotCount(progress: Dash.Progress) {
        #expect(ObjectiveProgressDisplay(progress) == nil)
    }
}
