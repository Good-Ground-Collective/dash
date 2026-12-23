import Foundation

/// An objective's description, which is untrusted Markdown, as one styled text. Each block keeps its own line,
/// and only web and mail links stay links.
nonisolated enum ObjectiveDescriptionText {
    private static let linkSchemes: Set<String> = ["http", "https", "mailto"]

    static func attributed(from markdown: String) -> AttributedString {
        guard let parsed = try? AttributedString(markdown: markdown) else { return AttributedString(markdown) }

        var text = AttributedString()
        var previous: PresentationIntent?
        for run in parsed.runs {
            var piece = AttributedString(parsed[run.range])
            if let link = run.link, !linkSchemes.contains(link.scheme?.lowercased() ?? "") {
                piece.link = nil
            }
            if isHeading(run.presentationIntent) {
                piece.inlinePresentationIntent = .stronglyEmphasized
            }
            if run.presentationIntent != previous {
                text += AttributedString(separator(before: run.presentationIntent, after: previous))
                text += AttributedString(marker(for: run.presentationIntent))
            }
            piece.presentationIntent = nil
            text += piece
            previous = run.presentationIntent
        }
        return text
    }

    private static func isHeading(_ intent: PresentationIntent?) -> Bool {
        intent?.components.contains { component in
            if case .header = component.kind { true } else { false }
        } ?? false
    }

    /// Items of one list sit on consecutive lines; other blocks have a blank line between them.
    private static func separator(before intent: PresentationIntent?, after previous: PresentationIntent?) -> String {
        guard let previous else { return "" }
        let lists = Set(listIdentities(of: previous))
        return lists.isDisjoint(with: listIdentities(of: intent)) ? "\n\n" : "\n"
    }

    private static func listIdentities(of intent: PresentationIntent?) -> [Int] {
        (intent?.components ?? []).compactMap { component in
            switch component.kind {
            case .orderedList, .unorderedList: component.identity
            default: nil
            }
        }
    }

    /// The bullet or number that starts a list item. Components run from the innermost block outwards.
    private static func marker(for intent: PresentationIntent?) -> String {
        let components = intent?.components ?? []
        guard let index = components.firstIndex(where: { ordinal(of: $0) != nil }),
            let number = ordinal(of: components[index])
        else { return "" }

        let isOrdered = components.dropFirst(index + 1).first?.kind == .orderedList
        return isOrdered ? "\(number). " : "• "
    }

    private static func ordinal(of component: PresentationIntent.IntentType) -> Int? {
        if case .listItem(let ordinal) = component.kind { ordinal } else { nil }
    }
}
