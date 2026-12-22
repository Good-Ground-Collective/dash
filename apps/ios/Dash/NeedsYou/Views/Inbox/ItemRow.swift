import SwiftUI

struct ItemRow: View {
    let item: NeedsYouItem

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(item.kindLabel)
                Spacer()
                if let openedAt = item.openedAt {
                    Text(openedAt, format: .relative(presentation: .named))
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)

            Text(item.title)
                .font(.headline)
                .lineLimit(3)

            Text(item.source)
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

#Preview {
    List {
        ItemRow(item: NeedsYouSample.question)
        ItemRow(item: NeedsYouSample.lostAgent)
    }
}
