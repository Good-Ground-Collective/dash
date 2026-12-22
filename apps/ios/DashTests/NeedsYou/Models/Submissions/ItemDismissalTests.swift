import Foundation
import Testing

@testable import Dash

struct ItemDismissalTests {
    @Test(arguments: [CancellationError(), URLError(.cancelled)] as [any Error])
    func staysReadyWhenTheSendIsCancelled(cancellation: any Error) async {
        let dismissal = ItemDismissal { throw cancellation }

        await dismissal.dismiss()

        #expect(dismissal.state == .ready)
    }
}
