import 'package:material_ui/material_ui.dart';
import 'package:pontive_flutter/pontive_flutter.dart';

/// One Pontive for the whole app, from pontive.json, which
/// `flutter run --dart-define-from-file=pontive.json` builds in.
final pontive = Pontive.fromEnvironment();

void main() => runApp(const MyApp());

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'My App',
      theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: Colors.indigo)),
      home: const Scaffold(body: SafeArea(child: Account())),
    );
  }
}

/// Sign in, sign up, and show who is signed in.
class Account extends StatefulWidget {
  const Account({super.key});

  @override
  State<Account> createState() => _AccountState();
}

class _AccountState extends State<Account> {
  String? failure;

  // Opens the sign-in or sign-out page in the browser.
  Future<void> run(Future<void> Function() action) async {
    setState(() => failure = null);
    try {
      await action();
    } on UserCancelledException {
      // The user closed the page: nothing to say.
    } on PontiveException catch (e) {
      setState(() => failure = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    // The signed-in user, kept up to date: after a sign-in, a sign-out, or a
    // session that ended on the server.
    return StreamBuilder<AuthState>(
      stream: pontive.state,
      initialData: pontive.currentState,
      builder: (context, snapshot) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 16,
            children: [
              switch (snapshot.data!) {
                AuthLoading() => const CircularProgressIndicator(),
                SignedIn(:final user) => Column(
                  spacing: 16,
                  children: [
                    Text('Signed in as ${user.email ?? user.id}'),
                    FilledButton(onPressed: () => run(pontive.signOut), child: const Text('Sign out')),
                  ],
                ),
                SignedOut() => Column(
                  spacing: 16,
                  children: [
                    FilledButton(onPressed: () => run(pontive.signIn), child: const Text('Sign in')),
                    OutlinedButton(
                      onPressed: () => run(() => pontive.signIn(const SignInOptions(prompt: 'create'))),
                      child: const Text('Sign up'),
                    ),
                  ],
                ),
              },
              if (failure != null)
                Text(failure!, textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ],
          ),
        ),
      ),
    );
  }
}
