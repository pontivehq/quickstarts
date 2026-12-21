/**
 * Pontive's quick-start guides: the one source the
 * dashboard, the docs and `pontive init` render, and the guide check runs.
 */

/** Signs people in (job 1, or a client platform), or protects the developer's API (job 2). */
export type GuideJob = "sign-in" | "api";

/**
 * Where a sign-in guide's screen is (pontive-spec 61 §7.3): `hosted`, Pontive
 * Hosted Sign-in, the instance's own page, which the app sends the browser to
 * and back; `embedded`, PontKit Embedded Widgets, `<Signin>` and `<Signup>` on
 * the app's own pages. A native guide is `hosted`.
 */
export type GuideSignIn = "hosted" | "embedded";
/** Where the quick start lists it. */
export type GuideGroup = "front-end" | "full-stack" | "server-rendered" | "mobile" | "api";

export type GuideLanguage = "typescript" | "javascript" | "python" | "go" | "swift" | "kotlin" | "dart";

/**
 * The variables a guide's env file holds. The dashboard fills them in; none of
 * them is ever in a browser bundle but the client id. `PONTIVE_API_IDENTIFIER`
 * is the developer's registered API (`api://acme`); `API_URL` is where that API
 * answers, `http://localhost:` and its guide's `api.port`. `NUXT_API_URL` is
 * the same address under the name Nuxt's runtime config reads (`apiUrl`).
 * `PONTIVE_REDIRECT_URI` is a native app's redirect: its bundle ID or package
 * name as the scheme and the guide's `app.callbackHost` (`com.acme.app://auth`).
 */
export type GuideVariable =
  | "PONTIVE_ISSUER"
  | "PONTIVE_CLIENT_ID"
  | "PONTIVE_CLIENT_SECRET"
  | "PONTIVE_SESSION_SECRET"
  | "PONTIVE_API_IDENTIFIER"
  | "API_URL"
  | "NUXT_API_URL"
  | "PONTIVE_REDIRECT_URI";

/** One exact change to a file the framework's scaffold wrote: `find` occurs in it once and becomes `replace`. */
export interface GuideEdit {
  find: string;
  replace: string;
}

export interface GuideStep {
  /** The file, from the project's root, with `/` separators. */
  path: string;
  /** `create`: a new file. `replace`: the scaffold's file, replaced whole. `edit`: changes to the scaffold's file. */
  action: "create" | "replace" | "edit";
  /** What the step does, in one sentence. */
  title: string;
  /** The file's language, for highlighting: typescript, tsx, javascript, python, go, html, swift, kotlin, dart. */
  language: string;
  /** `create` and `replace`: the whole file. */
  content?: string;
  /** `edit`: the changes, in order. Show each `replace`; apply them with {@link applyEdits}. */
  edits?: GuideEdit[];
}

/**
 * A sign-in guide's part for an app that calls the developer's API (the quick
 * start's second question, pontive-spec 61 §7): sign-in asks for a token
 * addressed to the API, and a page calls it. Pair it with an API guide.
 */
export interface GuideCallsApi {
  /** Added to the env file, after the guide's own. */
  variables: GuideVariable[];
  /** Each replaces the guide's step for the same file, or comes after the guide's steps. */
  steps: GuideStep[];
}

export interface Guide {
  /** Stable: `nextjs`, `react`, `express`, `express-api` … */
  id: string;
  /** The framework, as a developer names it. */
  name: string;
  job: GuideJob;
  /**
   * Sign-in guides: the framework it is for, the id of that framework's own
   * guide. A framework with two ways to sign in has a second guide,
   * `{framework}-{signIn}`, for the same app ({@link signInGuide}).
   */
  framework?: string;
  /** Sign-in guides: where the sign-in screen is. */
  signIn?: GuideSignIn;
  group: GuideGroup;
  language: GuideLanguage;
  /** Sign-in guides: the Pontive app the guide needs. */
  app?: GuideWebApp | GuideNativeApp;
  /** API guides: where the API listens, its example route and the scope that route requires. */
  api?: {
    port: number;
    route: string;
    scope: string;
  };
  /** Making the project: shell commands, run in order, then the folder they made. */
  scaffold: { commands: string[]; dir: string };
  /** Shell commands that add Pontive's packages, in the project's folder. */
  install: string[];
  /**
   * The env file and the variables it holds, in order. A native guide's app
   * reads its settings from a file of its own in place of an env file: `plist`
   * (iOS), a property list, `android-resources` (Android), string resources,
   * and `dart-define` (Flutter), the JSON `--dart-define-from-file` reads; see
   * {@link envFile}.
   */
  env: { file: string; variables: GuideVariable[]; note?: string; format?: "dotenv" | "plist" | "android-resources" | "dart-define" };
  /** The files, in the order a developer writes them. */
  steps: GuideStep[];
  /** Starting it in development, and where it then answers. */
  run: { commands: string[]; url: string };
  /** Sign-in guides: what changes when the app calls the developer's API. Apply it with {@link withCallsApi}. */
  callsApi?: GuideCallsApi;
  /**
   * A guide done in an IDE rather than a terminal (iOS in Xcode, Android in
   * Android Studio): what to do there, in order, where the terminal guides have
   * commands. Its `scaffold.commands`, `install` and `run.commands` are then
   * empty.
   */
  ide?: GuideIde;
}

/** A web or single-page app's sign-in. Register the paths on loopback, port-less. */
export interface GuideWebApp {
  type: "web" | "spa";
  /** The dev server's port. */
  port: number;
  redirectPaths: string[];
  postLogoutPaths: string[];
}

/**
 * A native app's sign-in: its redirect and post-logout URI is its bundle ID
 * (iOS) or package name (Android) as the scheme and `callbackHost` as the host
 * (`com.acme.app://auth`), the guide's `PONTIVE_REDIRECT_URI` (pontive-spec 64
 * D8, D11). A Flutter app's, on both platforms, is its iOS bundle ID lowercased
 * (D13).
 */
export interface GuideNativeApp {
  type: "native";
  platform: "ios" | "android" | "flutter";
  callbackHost: string;
  /**
   * Android: the package the guide's files are written in (`com.example.myapp`),
   * their folder and `package` line. Show them for the app's own package name
   * with {@link withPackageName}.
   */
  packageName?: string;
  /**
   * Flutter: the iOS bundle ID the guide's project is made with
   * (`com.example.myApp`), its scaffold and redirect scheme. Show them for the
   * app's own bundle ID with {@link withBundleId}.
   */
  bundleId?: string;
}

/** What to do in the IDE, each a sentence, in order. A Flutter guide has none: it is done in a terminal. */
export interface GuideIde {
  /** The IDE, as a developer names it: `Xcode`, `Android Studio`. */
  name: string;
  /** Making the project. */
  create: string[];
  /** Adding Pontive's package. */
  install: string[];
  /** Running it. */
  run: string[];
}

/** Every guide, in the order the quick start lists them. */
export declare const guides: readonly Guide[];

/**
 * The guide with this id, or undefined. With `callsApi`, a sign-in guide as it
 * reads when the app calls the developer's API ({@link withCallsApi}).
 */
export declare function guide(id: string, options?: { callsApi?: boolean }): Guide | undefined;

/**
 * The ways a framework signs in, its own guide's first: `["hosted", "embedded"]`
 * where it has a guide for each. Empty for a framework with no sign-in guide.
 */
export declare function signInWays(framework: string): GuideSignIn[];

/**
 * A framework's sign-in guide for that way, or with none, the framework's own
 * guide; undefined when it has none that way. Both of a framework's guides are
 * for the same app: one app created for the framework works with either. With
 * `callsApi`, as {@link guide}.
 */
export declare function signInGuide(
  framework: string,
  signIn?: GuideSignIn,
  options?: { callsApi?: boolean },
): Guide | undefined;

/**
 * The guide as it reads when the app calls the developer's API: its env file
 * with `callsApi`'s variables, its steps with `callsApi`'s in their place. A
 * guide without `callsApi` comes back as it is. The result has no `callsApi`.
 */
export declare function withCallsApi(guide: Guide): Guide;

/**
 * A scaffold file with a step's edits applied. Throws when a `find` is not
 * in it exactly once: the scaffold has changed, and the guide must follow.
 */
export declare function applyEdits(source: string, edits: readonly GuideEdit[], path?: string): string;

/**
 * The env file's contents for these values, in the guide's order. A variable
 * with no value is left empty. A `plist` env is a property list whose keys are
 * those the Swift SDK reads: `Issuer`, `ClientID`, `RedirectURI`. An
 * `android-resources` env is string resources named as the Android SDK reads
 * them: `pontive_issuer`, `pontive_client_id`, `pontive_redirect_uri`. A
 * `dart-define` env is a JSON object of the variables, as
 * `flutter run --dart-define-from-file` reads it.
 */
export declare function envFile(guide: Guide, values: Partial<Record<GuideVariable, string>>): string;

/**
 * A native app's redirect URI: its bundle ID or package name as the scheme,
 * the guide's callback host (`com.acme.app://auth`). An Android or Flutter
 * scheme is lowercased, since Android matches schemes case-sensitively; a
 * Flutter app's ID is its iOS bundle ID (pontive-spec 64 D13).
 */
export declare function nativeRedirectUri(app: GuideNativeApp, appId: string): string;

/**
 * An Android guide written for this package name: its files in the package's
 * folder, with its `package` line. Any other guide, or the guide's own
 * example package, comes back as it is.
 */
export declare function withPackageName(guide: Guide, packageName: string): Guide;

/**
 * A Flutter guide written for this iOS bundle ID: its project made by
 * `flutter create` with the `--org` and name that give the bundle ID, where
 * one does, and its Android redirect scheme the bundle ID lowercased. Any
 * other guide, or the guide's own example bundle ID, comes back as it is.
 */
export declare function withBundleId(guide: Guide, bundleId: string): Guide;
