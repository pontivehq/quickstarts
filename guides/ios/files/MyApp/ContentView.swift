import Pontive
import SwiftUI

struct ContentView: View {
    let pontive: Pontive
    @State private var state: AuthState = .signedOut
    @State private var failure: String?

    var body: some View {
        VStack(spacing: 16) {
            switch state {
            case .signedIn(let user):
                Text("Signed in as \(user.email ?? user.id)")
                Button("Sign out") {
                    run { window in try await pontive.signOut(from: window) }
                }
            case .signedOut:
                Button("Sign in") {
                    run { window in _ = try await pontive.signIn(from: window) }
                }
                Button("Sign up") {
                    run { window in _ = try await pontive.signIn(from: window, options: SignInOptions(prompt: "create")) }
                }
            }
            if let failure {
                Text(failure).foregroundStyle(.red)
            }
        }
        .buttonStyle(.borderedProminent)
        .padding()
        // The signed-in user, kept up to date: after a sign-in, a sign-out, or
        // a session that ended on the server.
        .task {
            for await change in pontive.stateChanges { state = change }
        }
    }

    /// Opens the sign-in or sign-out page over the app's window.
    private func run(_ action: @escaping @MainActor (UIWindow) async throws -> Void) {
        guard let window = UIApplication.shared.connectedScenes
            .compactMap({ ($0 as? UIWindowScene)?.keyWindow })
            .first
        else { return }
        Task { @MainActor in
            failure = nil
            do {
                try await action(window)
            } catch WebAuthError.userCancelled {
                // The user closed the sheet: nothing to say.
            } catch {
                failure = error.localizedDescription
            }
        }
    }
}
