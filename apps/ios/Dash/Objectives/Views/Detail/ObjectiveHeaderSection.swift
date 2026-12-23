import SwiftUI

struct ObjectiveHeaderSection: View {
    let detail: ObjectiveDetail

    var body: some View {
        Section {
            Text(detail.summary.title)
                .font(.title2.weight(.semibold))
            if detail.summary.priority != nil || detail.due != nil {
                HStack {
                    if let priority = detail.summary.priority {
                        TonePill(label: priority.value, tone: .muted)
                    }
                    if let due = detail.due {
                        Text(due.text)
                            .font(.subheadline)
                    }
                }
            }
            ObjectiveProgressView(progress: detail.progress)
            if let engineer = detail.engineer {
                ObjectiveEngineerRow(engineer: engineer)
            }
        }
    }
}

#Preview {
    List {
        ObjectiveHeaderSection(detail: ObjectiveDetailSample.epic)
    }
}
