/// Signing this phone out of the app. Pushes are stopped first, while the device token still
/// authorizes asking for that, and only then is the token given up.
struct SignOut {
    let client: DashClient

    func run() async {
        await client.removePushRegistration()
        await client.signOut()
    }
}
