import Foundation

/// What the objective's screen shows from one load of it.
nonisolated struct ObjectiveDetail: Sendable, Equatable {
    let summary: ObjectiveSummary
    /// Empty for an epic.
    let epics: [EpicObjective]
    let progress: ObjectiveProgressSummary?
    /// Nil when the tracker has none or only blank text, or Mission Control didn't send the profile.
    let description: AttributedString?
    /// Nil when the tracker names none, or Mission Control didn't send the profile.
    let engineer: ObjectiveProfile.Engineer?
    /// The mission that ran over this very objective.
    let mission: MissionViewModel?

    /// A mission is kept only when its scope is the objective's own level, so an epic inside a running
    /// initiative mission shows none of its own.
    init(objective: Objective, mission: ObjectiveMission?, profile: ObjectiveProfile?) {
        let level: MissionScope.Kind
        switch objective {
        case .initiative(let initiative):
            level = .initiative
            summary = initiative.summary
            epics = initiative.epics
        case .epic(let epic):
            level = .epic
            summary = epic.summary
            epics = []
        }

        progress = ObjectiveProgressSummary(progress: summary.progress, epics: epics)
        description = profile?.description
            .flatMap { $0.allSatisfy(\.isWhitespace) ? nil : ObjectiveDescriptionText.attributed(from: $0) }
        engineer = profile?.engineer
        self.mission = mission.flatMap { $0.status.scope.kind == level ? MissionViewModel($0) : nil }
    }
}
