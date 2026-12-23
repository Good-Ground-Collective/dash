import Foundation

/// What to tell the person when Mission Control doesn't take a stop. The words are the web's.
nonisolated enum MissionStopFailureMessage {
    static func text(for error: Error) -> String {
        switch (error as? DashClientError)?.code {
        case "SIGN_IN_REQUIRED": String(localized: "Sign in again to ask the mission to stop.")
        case "MISSION_NOT_FOUND": String(localized: "No mission is running over this objective.")
        case "MISSION_COMPLETE": String(localized: "This mission is already complete.")
        default: String(localized: "Mission Control didn’t take that. Try again.")
        }
    }
}
