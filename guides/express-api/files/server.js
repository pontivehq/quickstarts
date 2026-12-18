import express from "express";
import { createResourceServer } from "@pontive/server/resource-server";
import { requireBearer, wellKnown } from "@pontive/server/express";

// Checks access tokens issued for this API: their signature, issuer, audience and expiry.
const api = createResourceServer({
  issuer: process.env.PONTIVE_ISSUER,
  resource: process.env.PONTIVE_API_IDENTIFIER,
});

const app = express();
app.use(wellKnown(api)); // the API's metadata, for clients that discover it

// No token or a bad one: 401. A token without the read scope: 403.
app.get("/api/data", requireBearer(api, { scopes: ["read"] }), (req, res) => {
  res.json({ caller: req.principal.sub, organization: req.principal.orgId ?? null });
});

const port = process.env.PORT ?? 4000;
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
