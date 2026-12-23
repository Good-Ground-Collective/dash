import SwiftUI

struct ObjectiveRow: View {
    let model: ObjectiveRowModel

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(model.title)
                .font(.headline)
                .lineLimit(3)

            if model.priority != nil || model.due != nil {
                ObjectiveBadges(priority: model.priority, due: model.due)
            }

            if let progress = model.progress {
                ObjectiveProgressLine(progress: progress)
            }

            if let nextTicketTitle = model.nextTicketTitle {
                Text("Next: \(nextTicketTitle)")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// The priority pill and the due day.
private struct ObjectiveBadges: View {
    let priority: String?
    let due: ObjectiveDueLabel?

    var body: some View {
        HStack(spacing: 8) {
            if let priority {
                Text(priority)
                    .fontWeight(.semibold)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 2)
                    .background(.quaternary, in: .capsule)
            }
            if let due {
                HStack(spacing: 4) {
                    if due.isOverdue {
                        Image(systemName: "exclamationmark.circle")
                            .accessibilityLabel("Overdue")
                    }
                    Text(due.text)
                }
                .foregroundStyle(due.isOverdue ? AnyShapeStyle(.red) : AnyShapeStyle(.secondary))
            }
        }
        .font(.caption)
    }
}

private struct ObjectiveProgressLine: View {
    let progress: ObjectiveProgressDisplay

    var body: some View {
        HStack(spacing: 8) {
            if case .counted(let done, let total) = progress {
                ProgressView(value: Double(done), total: Double(total))
                    .accessibilityHidden(true)
            }
            Text(progress.text)
                .font(.caption)
                .monospacedDigit()
                .foregroundStyle(.secondary)
        }
    }
}

#Preview {
    List {
        ForEach(ObjectivesSample.entries) { entry in
            ObjectiveRow(model: entry.row)
        }
    }
}
