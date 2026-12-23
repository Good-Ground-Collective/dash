import SwiftUI

/// The description, collapsed to six lines with a toggle that shows only when the text runs longer.
struct ObjectiveDescriptionView: View {
    private static let collapsedLines = 6

    let text: AttributedString

    @State private var isExpanded = false
    @State private var collapsedHeight: CGFloat = 0
    @State private var fullHeight: CGFloat = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(text)
                .lineLimit(isExpanded ? nil : Self.collapsedLines)
                .background(alignment: .topLeading) {
                    ZStack(alignment: .topLeading) {
                        Text(text)
                            .lineLimit(Self.collapsedLines)
                            .onGeometryChange(for: CGFloat.self, of: \.size.height) { collapsedHeight = $0 }
                        Text(text)
                            .fixedSize(horizontal: false, vertical: true)
                            .onGeometryChange(for: CGFloat.self, of: \.size.height) { fullHeight = $0 }
                    }
                    .hidden()
                    .accessibilityHidden(true)
                }
            if fullHeight > collapsedHeight + 1 {
                Button(isExpanded ? "Show less" : "Show more") {
                    isExpanded.toggle()
                }
                .buttonStyle(.borderless)
                .font(.subheadline.weight(.semibold))
            }
        }
    }
}

#Preview {
    List {
        ObjectiveDescriptionView(
            text: ObjectiveDescriptionText.attributed(
                from: """
                    ## Launch

                    Ship the [new billing flow](https://example.com).

                    - Invoices
                    - Receipts
                    - Refunds
                    - Credits
                    """
            )
        )
    }
}
