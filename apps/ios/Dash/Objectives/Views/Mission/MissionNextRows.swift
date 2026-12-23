import SwiftUI

/// One row per ticket an action applies to, or the action alone when the mission names none.
struct MissionNextRows: View {
    let action: MissionNextAction

    var body: some View {
        if action.steps.isEmpty {
            Text(action.label)
        }
        ForEach(action.steps) { step in
            VStack(alignment: .leading, spacing: 4) {
                Text(step.text)
                    .font(.subheadline.weight(.semibold))
                Text(step.title)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

#Preview {
    List {
        ForEach(ObjectiveDetailSample.missionViewModel.next) { MissionNextRows(action: $0) }
    }
}
