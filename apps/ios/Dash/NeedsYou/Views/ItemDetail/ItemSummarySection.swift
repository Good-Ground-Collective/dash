import SwiftUI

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
            agent.question.map(QuestionSummaryDetail.init)
        case .stoppedResponding(let agent):
            agent.sessionSummary.map { Text($0.text) }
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

private struct QuestionSummaryDetail: View {
    let question: NeedsYouQuestionSummary

    var body: some View {
        Text(question.text)
        ForEach(question.options ?? [], id: \.label) { option in
            OptionLabel(label: option.label, description: option.description)
        }
    }
}

#Preview {
    Form {
        ItemSummarySection(item: NeedsYouSample.lostAgent)
    }
}
