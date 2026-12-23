import SwiftUI

/// The progress label, a bar split by stage and, for counted tickets, how many are in each.
struct ObjectiveProgressView: View {
    let progress: ObjectiveProgressSummary?

    var body: some View {
        if let progress {
            VStack(alignment: .leading, spacing: 6) {
                Text(progress.label)
                    .font(.subheadline.weight(.semibold))
                ObjectiveProgressBar(segments: progress.segments)
                ForEach(progress.segments.filter { $0.count > 0 }) { segment in
                    ObjectiveStageCount(segment: segment)
                }
            }
            .accessibilityElement(children: .combine)
        } else {
            Text("No progress yet")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
    }
}

private struct ObjectiveProgressBar: View {
    let segments: [ObjectiveProgressSummary.Segment]

    var body: some View {
        GeometryReader { proxy in
            HStack(spacing: 0) {
                ForEach(segments) { segment in
                    segment.stage.color
                        .frame(width: proxy.size.width * segment.fraction)
                }
            }
        }
        .frame(height: 10)
        .background(.quaternary)
        .clipShape(.capsule)
        .accessibilityHidden(true)
    }
}

private struct ObjectiveStageCount: View {
    let segment: ObjectiveProgressSummary.Segment

    var body: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(segment.stage.color)
                .frame(width: 8, height: 8)
                .accessibilityHidden(true)
            switch segment.stage {
            case .done: Text("\(segment.count) done")
            case .review: Text("\(segment.count) in review")
            case .doing: Text("\(segment.count) in progress")
            case .open: Text("\(segment.count) to do")
            }
        }
        .font(.caption)
        .foregroundStyle(.secondary)
    }
}

extension ObjectiveProgressSummary.Stage {
    fileprivate var color: Color {
        switch self {
        case .done: .green
        case .review: .orange
        case .doing: .gray
        case .open: .gray.opacity(0.3)
        }
    }
}

#Preview {
    List {
        ObjectiveProgressView(
            progress: ObjectiveProgressSummary(
                progress: .tracker(done: 7, review: 2, doing: 3, total: 18),
                epics: []
            )
        )
        ObjectiveProgressView(progress: nil)
    }
}
