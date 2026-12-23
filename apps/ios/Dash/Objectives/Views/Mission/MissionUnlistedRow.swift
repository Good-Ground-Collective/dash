import SwiftUI

struct MissionUnlistedRow: View {
    let item: MissionUnlistedItem

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(item.reference) \(item.title)")
            HStack {
                Text(item.action)
                    .monospaced()
                if let pullReference = item.pullReference {
                    Text(pullReference)
                }
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

#Preview {
    List {
        MissionUnlistedRow(
            item: MissionUnlistedItem(
                id: "736",
                reference: "#736",
                title: "Accept mission status reports",
                action: "abandon",
                pullReference: "#815"
            )
        )
    }
}
