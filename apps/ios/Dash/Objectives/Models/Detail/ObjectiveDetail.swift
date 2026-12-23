import Foundation

/// What the objective's screen shows from one load of it.
nonisolated struct ObjectiveDetail: Sendable, Equatable {
    let summary: ObjectiveSummary
    /// Empty for an epic.
    let epics: [ObjectiveEpicRowModel]
    /// Nil when the objective has no due date, or one that is not a calendar day.
    let due: ObjectiveDueLabel?
    let progress: ObjectiveProgressSummary?
    /// Nil when the tracker has none or only blank text, or Mission Control didn't send the profile.
    let description: AttributedString?
    /// Nil when the tracker names none, or Mission Control didn't send the profile.
    let engineer: ObjectiveProfile.Engineer?
    /// The mission that ran over this very objective.
    private(set) var mission: MissionViewModel?

    /// A mission is kept only when its scope is the objective's own level, so an epic inside a running
    /// initiative mission shows none of its own.
    ///
    /// - Parameters:
    ///   - now: The moment the due date is worded at.
    ///   - timeZone: The reader's, which decides which day `now` falls on.
    init(
        objective: Objective,
        mission: ObjectiveMission?,
        profile: ObjectiveProfile?,
        now: Date,
        timeZone: TimeZone
    ) {
        let level: MissionScope.Kind
        let epicObjectives: [EpicObjective]
        switch objective {
        case .initiative(let initiative):
            level = .initiative
            summary = initiative.summary
            epicObjectives = initiative.epics
        case .epic(let epic):
            level = .epic
            summary = epic.summary
            epicObjectives = []
        }

        epics = epicObjectives.map(ObjectiveEpicRowModel.init)
        due = summary.dueDate.flatMap { ObjectiveDueLabel($0, now: now, timeZone: timeZone) }
        progress = ObjectiveProgressSummary(progress: summary.progress, epics: epicObjectives)
        description = profile?.description
            .flatMap { $0.allSatisfy(\.isWhitespace) ? nil : ObjectiveDescriptionText.attributed(from: $0) }
        engineer = profile?.engineer
        self.mission = mission.flatMap { Self.viewModel(of: $0, at: level) }
    }

    mutating func recordStopRequest(at requestedAt: Date) {
        mission?.recordStopRequest(at: requestedAt)
    }

    /// Takes a newer read of the mission on screen, kept under the same rule as the first.
    mutating func replaceMission(with newer: ObjectiveMission?) {
        guard let shown = mission else { return }
        mission = newer.flatMap { Self.viewModel(of: $0, at: shown.scope) }
    }

    private static func viewModel(of mission: ObjectiveMission, at level: MissionScope.Kind) -> MissionViewModel? {
        mission.status.scope.kind == level ? MissionViewModel(mission) : nil
    }
}
