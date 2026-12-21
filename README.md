# Pontive quickstarts

The quick-start guides for [Pontive](https://pontive.com): how to add sign-in to an app, or protect an API, in each framework Pontive has an SDK for. Each guide is written once, here, and the same guide is shown in the Pontive dashboard, in the docs and by `pontive init`.

Every guide is checked on every change and every day: the framework's own scaffold at its latest version, the guide applied to it, the framework's lint, type-check and build, then the app started, signed in and out (or the API called with and without a good token). An iOS guide is built instead: Xcode's App template, made with XcodeGen, with the guide applied, built for the simulator and launched on it.

## The guides

| Guide | Framework | What it does |
| --- | --- | --- |
| `nextjs` | Next.js | Signs people in, on the server |
| `nextjs-embedded` | Next.js | Signs people in on your own pages, on the server |
| `react` | React on Vite | Signs people in, in the browser |
| `react-hosted` | React on Vite | Signs people in on your Pontive sign-in page, in the browser |
| `vue` | Vue on Vite | Signs people in, in the browser |
| `vue-hosted` | Vue on Vite | Signs people in on your Pontive sign-in page, in the browser |
| `nuxt` | Nuxt | Signs people in, on the server |
| `nuxt-embedded` | Nuxt | Signs people in on your own pages, on the server |
| `tanstack-start` | TanStack Start | Signs people in, on the server |
| `tanstack-start-embedded` | TanStack Start | Signs people in on your own pages, on the server |
| `react-router` | React Router (framework mode) | Signs people in, on the server |
| `react-router-embedded` | React Router (framework mode) | Signs people in on your own pages, on the server |
| `ios` | iOS, SwiftUI | Signs people in, in the system browser |
| `android` | Android, Jetpack Compose | Signs people in, in the browser |
| `flutter` | Flutter, iOS and Android | Signs people in, in the system browser |
| `express` | Express | Signs people in, on the server |
| `express-embedded` | Express | Signs people in on your own pages, on the server |
| `express-api` | Express | Accepts your app's access tokens |
| `fastapi` | FastAPI | Signs people in, on the server |
| `fastapi-embedded` | FastAPI | Signs people in on your own pages, on the server |
| `fastapi-api` | FastAPI | Accepts your app's access tokens |
| `flask` | Flask | Signs people in, on the server |
| `flask-embedded` | Flask | Signs people in on your own pages, on the server |
| `flask-api` | Flask | Accepts your app's access tokens |
| `django` | Django | Signs people in, on the server |
| `django-embedded` | Django | Signs people in on your own pages, on the server |
| `django-api` | Django | Accepts your app's access tokens |
| `go` | Go, net/http | Signs people in, on the server |
| `go-embedded` | Go, net/http | Signs people in on your own pages, on the server |
| `go-api` | Go, net/http | Accepts your app's access tokens |

## Using the package

```sh
npm install @pontive/quickstarts
```

```ts
import { applyEdits, envFile, guide } from "@pontive/quickstarts";

const nextjs = guide("nextjs")!;
nextjs.scaffold.commands; // ["npx create-next-app@latest my-app --yes", "cd my-app"]
nextjs.install;           // ["npm install @pontive/nextjs"]
envFile(nextjs, { PONTIVE_ISSUER: "https://…", PONTIVE_CLIENT_ID: "app_…" });
for (const step of nextjs.steps) {
  // create and replace: step.content is the whole file.
  // edit: step.edits change the scaffold's file; applyEdits applies them.
}
```

A framework may sign in two ways, for the same app (pontive-spec 61 §7.3): on the instance's hosted page (`signIn: "hosted"`, Pontive Hosted Sign-in) or with the widgets on the app's own `/login` and `/signup` (`"embedded"`, PontKit Embedded Widgets). Its own guide, whose id is the framework's, signs in one way; a second guide, `{framework}-{way}`, the other, for an app of the same type with the same paths. `signInWays("nextjs")` gives `["hosted", "embedded"]`, and `signInGuide("nextjs", "embedded")` the second guide (`guide.framework` names the framework).

When the app calls an API of the developer's, the quick start's second question, a sign-in guide reads differently: sign-in asks for a token addressed to the API, and a page calls it. `guide(id, { callsApi: true })` gives it that way (or `withCallsApi(guide)`), with `PONTIVE_API_IDENTIFIER` and `API_URL` added to its env file. Show it beside the API's own guide (`express-api`, `fastapi-api` and the rest).

`@pontive/quickstarts/guides.json` is the same guides as JSON, for anything that isn't JavaScript.

## A guide

A guide is a folder in `guides/`, listed in `guides/order.json`:

- `guide.json`: the framework, the app or API it needs, the scaffold command, what to install, the env file, the steps in order, and how to run it. Its `check` block is the guide check's and isn't published.
- `files/`: the files the steps create or replace, at their paths in the project.
- `calls-api/`: for a sign-in guide with a `callsApi` part, the files its steps create or replace. Each of its steps takes the place of the guide's step for the same file, or comes after the guide's steps. Its check reads `check.callsApi`: a server app's `page`, which calls the API once signed in, or a single-page app's `proxy`, the path its dev server passes on to the API (the React guide calls `/api` on its own origin, so the API needs no CORS).

An `edit` step changes a file the scaffold wrote: each `find` must occur in it exactly once. When a framework's scaffold changes, the check fails on the `find` it no longer has, and the guide is updated to follow.

A native app's guide (`app.type` `native`) is done in an IDE: its `ide` says what to do in Xcode or Android Studio where the others have commands. Its settings hold the issuer, the client id and the redirect URI, the app's bundle ID or package name as the scheme and `app.callbackHost` as the host (`nativeRedirectUri`): a `Pontive.plist` on iOS (`env.format` `plist`), string resources in `res/values/pontive.xml` on Android (`android-resources`). An Android guide's Kotlin files are written in an example package (`app.packageName`, `com.example.myapp`); `withPackageName` moves them to the app's own, folder and `package` line. Its steps create or replace files; there is no `edit`, since nothing checks the IDE's template.

A Flutter guide is done in a terminal on the project `flutter create` makes, so its edits are checked against that template. Its settings are `pontive.json` (`dart-define`), which `flutter run --dart-define-from-file=pontive.json` builds in. Its one redirect, on both platforms, is the iOS bundle ID lowercased (pontive-spec 64 D13), which the Android build sets as the `pontiveRedirectScheme` manifest placeholder. `withBundleId` shows it for the app's own bundle ID: the `flutter create` `--org` and project name that give that ID, and the scheme.

## Running the check

```sh
npm ci
npm test                         # the guides load and keep their rules
node scripts/check.mjs           # every guide, end to end
node scripts/check.mjs django    # one
node scripts/check.mjs django+api   # its callsApi part, calling a reference API
node scripts/check-ios.mjs       # the iOS guides, on macOS with Xcode and XcodeGen
node scripts/check-android.mjs   # the Android guides: a JDK, ANDROID_HOME and a running emulator
node scripts/check-flutter.mjs   # the Flutter guide: Flutter, and the Android SDK with an emulator; on macOS also Xcode
```

It needs Node 22 or later, Python 3.10 or later and Go 1.25 or later, and no credentials: it signs in against a local mock of a Pontive instance's auth server. To check the guides against an SDK build before it's released, point the check at it:

| Variable | The build |
| --- | --- |
| `QUICKSTARTS_NPM_TARBALLS` | A folder of `@pontive/*` tarballs (`npm pack`) |
| `QUICKSTARTS_PYTHON_WHEEL` | A `pontive` wheel |
| `QUICKSTARTS_GO_SDK` | A checkout of `pontive-go` |
| `QUICKSTARTS_SWIFT_SDK` | A checkout of `pontive-swift` |

## Releases

Every release is a patch. Merging the release pull request tags it and stages it on npm through trusted publishing, with provenance; it goes live once a maintainer approves it with 2FA, on npmjs.com or with `npm stage approve`.

## Licence

MIT
