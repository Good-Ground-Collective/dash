import SwiftUI

struct ObjectiveEngineerRow: View {
    let engineer: ObjectiveProfile.Engineer

    var body: some View {
        LabeledContent("Engineer") {
            HStack {
                if let avatar = engineer.avatarUrl.flatMap(URL.init(string:)), avatar.scheme == "https" {
                    AsyncImage(url: avatar) { image in
                        image.resizable()
                    } placeholder: {
                        Color.clear
                    }
                    .frame(width: 24, height: 24)
                    .clipShape(.circle)
                    .accessibilityHidden(true)
                }
                Text(engineer.name)
                if engineer.inherited {
                    Text("from the idea")
                        .foregroundStyle(.tertiary)
                }
            }
        }
    }
}

#Preview {
    List {
        ObjectiveEngineerRow(engineer: .init(name: "Grace Hopper", avatarUrl: nil, inherited: true))
    }
}
