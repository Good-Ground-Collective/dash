import Foundation

@testable import Dash

extension NeedsYouFixtures {
    static func item(named name: String) throws -> NeedsYouItem {
        try JSONDecoder.missionControl.decode(NeedsYouItem.self, from: data(named: name))
    }

    static func ask(named name: String) throws -> NeedsYouAsk {
        guard let ask = try item(named: name).openAsks.first else {
            throw UnexpectedFixtureShape(name: name, expected: "an item with an ask")
        }
        return ask
    }
}
