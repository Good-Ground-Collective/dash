import SwiftUI

/// An option the person can pick.
struct OptionRow: View {
    let option: NeedsYouOption
    let isMultiSelect: Bool
    let isSelected: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            HStack(alignment: .firstTextBaseline) {
                Image(systemName: symbol)
                    .foregroundStyle(.tint)
                    .accessibilityHidden(true)
                OptionLabel(label: option.label, description: option.description)
                    .foregroundStyle(.primary)
            }
        }
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var symbol: String {
        if isMultiSelect {
            return isSelected ? "checkmark.square.fill" : "square"
        }
        return isSelected ? "largecircle.fill.circle" : "circle"
    }
}

#Preview {
    Form {
        OptionRow(
            option: NeedsYouOption(label: "Table", description: "Dense", preview: nil, variant: nil),
            isMultiSelect: false,
            isSelected: true,
            toggle: {}
        )
    }
}
