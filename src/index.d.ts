/**
 * Pontive's quick-start guides: the one source the
 * dashboard, the docs and `pontive init` render, and the guide check runs.
 */

/** Signs people in (job 1, or a client platform), or protects the developer's API (job 2). */
export type GuideJob = "sign-in" | "api";

/** Where the quick start lists it. */
export type GuideGroup = "front-end" | "full-stack" | "server-rendered" | "api";

export type GuideLanguage = "typescript" | "javascript" | "python" | "go";

/** The variables a guide's env file holds. The dashboard fills them in; none of them is ever in a browser bundle but the client id. */
export type GuideVariable =
  | "PONTIVE_ISSUER"
  | "PONTIVE_CLIENT_ID"
  | "PONTIVE_CLIENT_SECRET"
  | "PONTIVE_SESSION_SECRET"
  | "PONTIVE_API_IDENTIFIER";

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
  /** The file's language, for highlighting: typescript, tsx, javascript, python, go, html. */
  language: string;
  /** `create` and `replace`: the whole file. */
  content?: string;
  /** `edit`: the changes, in order. Show each `replace`; apply them with {@link applyEdits}. */
  edits?: GuideEdit[];
}

export interface Guide {
  /** Stable: `nextjs`, `react`, `express`, `express-api` … */
  id: string;
  /** The framework, as a developer names it. */
  name: string;
  job: GuideJob;
  group: GuideGroup;
  language: GuideLanguage;
  /** Sign-in guides: the Pontive app the guide needs. Register the paths on loopback, port-less. */
  app?: {
    type: "web" | "spa";
    /** The dev server's port. */
    port: number;
    redirectPaths: string[];
    postLogoutPaths: string[];
  };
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
  /** The env file and the variables it holds, in order. */
  env: { file: string; variables: GuideVariable[]; note?: string };
  /** The files, in the order a developer writes them. */
  steps: GuideStep[];
  /** Starting it in development, and where it then answers. */
  run: { commands: string[]; url: string };
}

/** Every guide, in the order the quick start lists them. */
export declare const guides: readonly Guide[];

/** The guide with this id, or undefined. */
export declare function guide(id: string): Guide | undefined;

/**
 * A scaffold file with a step's edits applied. Throws when a `find` is not
 * in it exactly once: the scaffold has changed, and the guide must follow.
 */
export declare function applyEdits(source: string, edits: readonly GuideEdit[], path?: string): string;

/** The env file's contents for these values, in the guide's order. A variable with no value is left empty. */
export declare function envFile(guide: Guide, values: Partial<Record<GuideVariable, string>>): string;
