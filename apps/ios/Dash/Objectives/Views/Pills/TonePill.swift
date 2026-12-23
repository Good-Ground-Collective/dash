import SwiftUI

/// A short status on a capsule. The words carry the meaning; the colour only repeats it.
struct TonePill: View {
    let label: String
    let tone: PillTone

    var body: some View {
        Text(label)
            .font(.caption.weight(.semibold))
            .foregroundStyle(tone.color)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(tone.color.opacity(0.15), in: .capsule)
    }
}

extension PillTone {
    var color: Color {
        switch self {
        case .muted: .secondary
        case .ok: .green
        case .warn: .orange
        case .bad: .red
        }
    }
}

#Preview {
    VStack {
        TonePill(label: "Running", tone: .ok)
        TonePill(label: "Waiting on you", tone: .warn)
        TonePill(label: "Stopped reporting", tone: .bad)
        TonePill(label: "P2", tone: .muted)
    }
}
