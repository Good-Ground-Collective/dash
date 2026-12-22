/// The lengths Mission Control accepts, counted as it counts them, in UTF-16 units.
nonisolated enum AnswerLimits {
    static let label = 1...200
    static let freeText = 4000
}
