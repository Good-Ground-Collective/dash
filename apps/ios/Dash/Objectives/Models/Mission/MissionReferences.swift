/// Short names for tickets and pull requests, read from the mission's own repository.
nonisolated struct MissionReferences: Sendable {
    /// The mission's repository as `owner/name`.
    let repository: String?

    /// `#412` for a number or an `owner/repo#n` id in the mission's repository, whatever its letter case;
    /// `repo#412` for one in another repository; a Jira key as it is.
    func ticket(_ id: String) -> String {
        if let issue = id.wholeMatch(of: /([^\/\s#]+)\/([^\/\s#]+)#([0-9]+)/) {
            let (_, owner, name, number) = issue.output
            let isOwn = repository?.lowercased() == "\(owner)/\(name)".lowercased()
            return isOwn ? "#\(number)" : "\(name)#\(number)"
        }
        return id.wholeMatch(of: /[0-9]+/) == nil ? id : "#\(id)"
    }

    func pullRequest(_ number: Int) -> String {
        "#\(number)"
    }
}
