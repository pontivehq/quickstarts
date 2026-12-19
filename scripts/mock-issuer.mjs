// A stand-in for a Pontive instance's auth server, for the guide check: OIDC
// discovery, keys, an authorize endpoint that signs the test user in at once,
// tokens, userinfo, revocation and logout. Nothing about it is Pontive's own
// behaviour beyond the standards the SDKs speak; the nightly check signs in
// against a real development instance.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from "jose";

export const TEST_USER = { sub: "user_quickstart", email: "dev@example.com", name: "Dev Example" };

const b64url = (buf) => Buffer.from(buf).toString("base64url");

/**
 * Starts the issuer on a free port of 127.0.0.1. `mint({ aud, scope })` signs
 * an access token for an API guide's checks; `verify(token)` checks one it
 * signed and returns its claims.
 */
export async function startMockIssuer() {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "check-1", alg: "ES256", use: "sig" };
  /** code → what the authorization request asked for. */
  const codes = new Map();
  /** refresh token → the grant it continues. */
  const refreshTokens = new Map();
  const log = [];

  let issuer = "";

  async function sign(claims, typ, ttl = 3600) {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ ...claims })
      .setProtectedHeader({ alg: "ES256", kid: jwk.kid, typ })
      .setIssuer(issuer)
      .setIssuedAt(now)
      .setNotBefore(now - 5)
      .setExpirationTime(now + ttl)
      .setJti(b64url(randomBytes(9)))
      .sign(privateKey);
  }

  function mint({ aud, scope, sub = TEST_USER.sub, clientId = "app_quickstartcheck" }) {
    return sign({ sub, aud, scope, client_id: clientId }, "at+jwt");
  }

  async function tokens(grant) {
    const sid = grant.sid;
    const accessToken = await sign(
      { sub: TEST_USER.sub, aud: grant.resource ?? grant.clientId, scope: grant.scope, client_id: grant.clientId, sid, email: TEST_USER.email },
      "at+jwt",
    );
    const idToken = await sign(
      { sub: TEST_USER.sub, aud: grant.clientId, nonce: grant.nonce, sid, email: TEST_USER.email, email_verified: true, name: TEST_USER.name },
      "JWT",
    );
    const refreshToken = b64url(randomBytes(24));
    refreshTokens.set(refreshToken, grant);
    return { access_token: accessToken, id_token: idToken, refresh_token: refreshToken, token_type: "Bearer", expires_in: 3600, scope: grant.scope };
  }

  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
    res.end(JSON.stringify(body));
  };

  async function readForm(req) {
    let body = "";
    for await (const chunk of req) body += chunk;
    return new URLSearchParams(body);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    log.push(`${req.method} ${url.pathname}`);
    try {
      if (url.pathname === "/.well-known/openid-configuration" || url.pathname === "/.well-known/oauth-authorization-server") {
        return json(res, 200, {
          issuer,
          authorization_endpoint: `${issuer}/oauth2/authorize`,
          token_endpoint: `${issuer}/oauth2/token`,
          userinfo_endpoint: `${issuer}/oauth2/userinfo`,
          jwks_uri: `${issuer}/oauth2/jwks.json`,
          end_session_endpoint: `${issuer}/oauth2/logout`,
          revocation_endpoint: `${issuer}/oauth2/revoke`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["ES256"],
          token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
          scopes_supported: ["openid", "email", "profile", "offline_access"],
        });
      }
      if (url.pathname === "/oauth2/jwks.json") return json(res, 200, { keys: [jwk] });

      if (url.pathname === "/oauth2/authorize") {
        const q = url.searchParams;
        const missing = ["client_id", "redirect_uri", "state", "code_challenge"].filter((k) => !q.get(k));
        if (missing.length > 0 || q.get("code_challenge_method") !== "S256" || q.get("response_type") !== "code") {
          return json(res, 400, { error: "invalid_request", error_description: `missing or wrong: ${missing.join(", ") || "code_challenge_method or response_type"}` });
        }
        const code = b64url(randomBytes(18));
        codes.set(code, {
          clientId: q.get("client_id"),
          redirectUri: q.get("redirect_uri"),
          challenge: q.get("code_challenge"),
          nonce: q.get("nonce") ?? undefined,
          scope: q.get("scope") ?? "openid",
          resource: q.get("resource") ?? undefined,
          sid: `sid_${b64url(randomBytes(6))}`,
        });
        const back = new URL(q.get("redirect_uri"));
        back.searchParams.set("code", code);
        back.searchParams.set("state", q.get("state"));
        back.searchParams.set("iss", issuer);
        res.writeHead(302, { location: back.toString() });
        return res.end();
      }

      if (url.pathname === "/oauth2/token" && req.method === "POST") {
        const form = await readForm(req);
        const grantType = form.get("grant_type");
        if (grantType === "authorization_code") {
          const grant = codes.get(form.get("code") ?? "");
          codes.delete(form.get("code") ?? "");
          if (!grant) return json(res, 400, { error: "invalid_grant" });
          const verifier = form.get("code_verifier") ?? "";
          if (b64url(createHash("sha256").update(verifier).digest()) !== grant.challenge) {
            return json(res, 400, { error: "invalid_grant", error_description: "PKCE verification failed" });
          }
          if (form.get("redirect_uri") !== grant.redirectUri) return json(res, 400, { error: "invalid_grant", error_description: "redirect_uri mismatch" });
          return json(res, 200, await tokens(grant));
        }
        if (grantType === "refresh_token") {
          const grant = refreshTokens.get(form.get("refresh_token") ?? "");
          if (!grant) return json(res, 400, { error: "invalid_grant" });
          refreshTokens.delete(form.get("refresh_token") ?? "");
          return json(res, 200, await tokens(grant));
        }
        return json(res, 400, { error: "unsupported_grant_type" });
      }

      if (url.pathname === "/oauth2/userinfo") {
        return json(res, 200, { sub: TEST_USER.sub, email: TEST_USER.email, email_verified: true, name: TEST_USER.name });
      }
      if (url.pathname === "/oauth2/revoke") {
        res.writeHead(200);
        return res.end();
      }
      if (url.pathname === "/oauth2/logout") {
        const target = url.searchParams.get("post_logout_redirect_uri");
        if (target) {
          res.writeHead(302, { location: target });
          return res.end();
        }
        res.writeHead(200, { "content-type": "text/plain" });
        return res.end("Signed out");
      }
      json(res, 404, { error: "not_found" });
    } catch (err) {
      json(res, 500, { error: "server_error", error_description: String(err) });
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${server.address().port}`;

  return {
    issuer,
    mint,
    verify: async (token) => (await jwtVerify(token, publicKey, { issuer })).payload,
    log,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
