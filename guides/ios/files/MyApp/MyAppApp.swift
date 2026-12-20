import Pontive
import SwiftUI

@main
struct MyAppApp: App {
    /// Pontive.plist holds the instance's issuer, this app's client id and its redirect URI.
    private let pontive: Pontive = {
        do {
            return Pontive(configuration: try Configuration(plist: "Pontive"))
        } catch {
            fatalError("Pontive.plist: \(error)")
        }
    }()

    var body: some Scene {
        WindowGroup {
            ContentView(pontive: pontive)
        }
    }
}
