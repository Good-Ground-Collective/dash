import SwiftUI

/// The sheet that asks before a mission is asked to stop. It is a sheet, not a confirmation dialog, because a
/// dialog anchored to its button leaves Cancel out.
struct MissionStopConfirmation: View {
    let confirm: () -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Text(
                    "The orchestrator is asked to stop after its current step. Open pull requests are left as they are."
                )
                .multilineTextAlignment(.center)

                Button(role: .destructive) {
                    confirm()
                    dismiss()
                } label: {
                    Text("Ask it to stop")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)

                Button(role: .cancel) {
                    dismiss()
                } label: {
                    Text("Cancel")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            }
            .controlSize(.large)
            .padding()
        }
        .presentationDetents([.medium])
    }
}

#Preview {
    MissionStopConfirmation {}
}
