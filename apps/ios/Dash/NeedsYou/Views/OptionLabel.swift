import SwiftUI

/// An option's label with its description under it.
struct OptionLabel: View {
    let label: String
    let description: String?

    var body: some View {
        VStack(alignment: .leading) {
            Text(label)
            if let description {
                Text(description)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

#Preview {
    OptionLabel(label: "Table", description: "Dense")
}
