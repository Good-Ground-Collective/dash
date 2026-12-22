import SwiftUI

/// What the item is about.
struct ItemSummarySection: View {
    let item: NeedsYouItem

    var body: some View {
        Section {
            Text(item.title)
                .font(.headline)
            LabeledContent("From", value: item.source)
            ItemKindDetail(item: item)
        }
    }
}

/// What only some kinds have to say.
private struct ItemKindDetail: View {
    let item: NeedsYouItem

    var body: some View {
        switch item {
        case .needsInput(let agent) where agent.asks.isEmpty:
            if let question = agent.question {
                Text(question.text)
                ForEach(question.options ?? [], id: \.label) { option in
                    OptionLabel(label: option.label, description: option.description)
                }
            }
        case .stoppedResponding(let agent):
            if let summary = agent.sessionSummary {
                Text(summary.text)
            }
        case .majorBreak(let failure):
            LabeledContent("Branch", value: failure.workflow.branch)
            LabeledContent("Run", value: failure.workflow.runNumber.formatted(.number.grouping(.never)))
        case .mention(let mention):
            Text(mention.mention.excerpt)
        case .needsInput, .artifactToLookAt, .unknown:
            EmptyView()
        }
    }
}

#Preview {
    Form {
        ItemSummarySection(item: NeedsYouSample.lostAgent)
    }
}
