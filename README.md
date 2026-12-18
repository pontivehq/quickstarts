# Pontive quickstarts

The quick-start guides for [Pontive](https://pontive.com): how to add sign-in to an app, or protect an API, in each framework Pontive has an SDK for. Each guide is written once, here, and the same guide is shown in the Pontive dashboard, in the docs and by `pontive init`.

Every guide is checked on every change and every day: the framework's own scaffold at its latest version, the guide applied to it, the framework's lint, type-check and build, then the app started, signed in and out (or the API called with and without a good token).

## The guides

| Guide | Framework | What it does |
| --- | --- | --- |
| `nextjs` | Next.js | Signs people in, on the server |
| `react` | React on Vite | Signs people in, in the browser |
| `express` | Express | Signs people in, on the server |
| `express-api` | Express | Accepts your app's access tokens |
| `fastapi` | FastAPI | Signs people in, on the server |
| `fastapi-api` | FastAPI | Accepts your app's access tokens |
| `flask` | Flask | Signs people in, on the server |
| `flask-api` | Flask | Accepts your app's access tokens |
| `django` | Django | Signs people in, on the server |
| `django-api` | Django | Accepts your app's access tokens |
| `go` | Go, net/http | Signs people in, on the server |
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

`@pontive/quickstarts/guides.json` is the same guides as JSON, for anything that isn't JavaScript.

## A guide

A guide is a folder in `guides/`, listed in `guides/order.json`:

- `guide.json`: the framework, the app or API it needs, the scaffold command, what to install, the env file, the steps in order, and how to run it. Its `check` block is the guide check's and isn't published.
- `files/`: the files the steps create or replace, at their paths in the project.

An `edit` step changes a file the scaffold wrote: each `find` must occur in it exactly once. When a framework's scaffold changes, the check fails on the `find` it no longer has, and the guide is updated to follow.

## Running the check

```sh
npm ci
npm test                         # the guides load and keep their rules
node scripts/check.mjs           # every guide, end to end
node scripts/check.mjs django    # one
```

It needs Node 22 or later, Python 3.10 or later and Go 1.25 or later, and no credentials: it signs in against a local mock of a Pontive instance's auth server. To check the guides against an SDK build before it's released, point the check at it:

| Variable | The build |
| --- | --- |
| `QUICKSTARTS_NPM_TARBALLS` | A folder of `@pontive/*` tarballs (`npm pack`) |
| `QUICKSTARTS_PYTHON_WHEEL` | A `pontive` wheel |
| `QUICKSTARTS_GO_SDK` | A checkout of `pontive-go` |

## Releases

Every release is a patch. Merging the release pull request tags it and stages it on npm through trusted publishing, with provenance; it goes live once a maintainer approves it with 2FA, on npmjs.com or with `npm stage approve`.

## Licence

MIT
