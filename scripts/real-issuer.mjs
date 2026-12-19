// The guide check against a real Pontive instance (pontive-spec 61 §9, D10),
// as the private CI runs it nightly: the same checks as against the mock
// issuer, with a real sign-in in a headless browser and real tokens.
//
// This repo holds no credential. The CI writes what a run signs in with to a
// file and names it in QUICKSTARTS_REAL:
//
//   {
//     "issuer":   "https://….auth.us.pontive-dev.com",
//     "user":     { "email": "…", "password": "…" },          made for the run
//     "clients":  { "<guide id>": { "client_id": "app_…", "client_secret": "…" } },
//     "callers":  { "<api guide id>": { "client_id": "sa_…", "client_secret": "…" } },
//     "elsewhere": "api://…"                                    another API the callers are granted
//   }
//
// A sign-in guide's client is its app (a web app's secret, none for a SPA);
// an API guide's caller is a service account granted the guide's API and
// `elsewhere`, whose client-credentials tokens are the API's 401, 403 and 200.
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

async function json(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${url}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

const fromB64 = (part) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

/** The claims of a JWT, unchecked: for naming the caller a token is for. */
export function claimsOf(token) {
  return fromB64(token.split(".")[1]);
}

export async function loadRealIssuer(file) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const issuer = String(doc.issuer ?? "").replace(/\/+$/, "");
  const discovery = await json(`${issuer}/.well-known/openid-configuration`);
  if (discovery.issuer !== issuer) throw new Error(`${file}: the issuer's discovery names ${discovery.issuer}, not ${issuer}`);

  let keys = null;
  async function key(kid) {
    for (const refresh of [false, true]) {
      if (!keys || refresh) keys = (await json(discovery.jwks_uri)).keys;
      const jwk = keys.find((k) => k.kid === kid);
      if (jwk) return createPublicKey({ key: jwk, format: "jwk" });
    }
    throw new Error(`no key ${kid} in ${discovery.jwks_uri}`);
  }

  return {
    issuer,
    /** The keys' path on the issuer, as a guide's proxy reaches it. */
    jwksPath: new URL(discovery.jwks_uri).pathname,
    user: doc.user,
    elsewhere: doc.elsewhere,

    client(guideId) {
      const c = doc.clients?.[guideId];
      if (!c) throw new Error(`${file} has no client for ${guideId}`);
      return { clientId: c.client_id, clientSecret: c.client_secret };
    },

    /** An access token for `aud` with `scope`, from the API guide's caller. */
    mintFor(guideId) {
      const caller = doc.callers?.[guideId];
      if (!caller) throw new Error(`${file} has no caller for ${guideId}`);
      return async ({ aud, scope }) => {
        const body = await json(discovery.token_endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            authorization: `Basic ${Buffer.from(`${encodeURIComponent(caller.client_id)}:${encodeURIComponent(caller.client_secret)}`).toString("base64")}`,
          },
          body: new URLSearchParams({ grant_type: "client_credentials", resource: aud, scope }).toString(),
        });
        return body.access_token;
      };
    },

    /** A token the issuer signed and that has not expired: its claims, else a throw. */
    async verify(token) {
      const [h, p, s] = token.split(".");
      const header = fromB64(h);
      if (header.alg !== "RS256") throw new Error(`unexpected alg ${header.alg}`);
      const ok = verify("sha256", Buffer.from(`${h}.${p}`), await key(header.kid), Buffer.from(s, "base64url"));
      if (!ok) throw new Error("bad signature");
      const claims = fromB64(p);
      if (claims.iss !== issuer) throw new Error(`iss ${claims.iss}`);
      if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) throw new Error("expired");
      return claims;
    },

    close: async () => {},
  };
}
