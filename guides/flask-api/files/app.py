import os

from dotenv import load_dotenv
from flask import Flask
from pontive import ResourceServer
from pontive.flask import current_principal, register_well_known, require_bearer

load_dotenv(".env.local")

# Checks access tokens issued for this API: their signature, issuer, audience and expiry.
api = ResourceServer(issuer=os.environ["PONTIVE_ISSUER"], resource=os.environ["PONTIVE_API_IDENTIFIER"])

app = Flask(__name__)
register_well_known(app, api)  # the API's metadata, for clients that discover it


# No token or a bad one: 401. A token without the read scope: 403.
@app.get("/api/data")
@require_bearer(api, scopes=["read"])
def data() -> dict[str, str | None]:
    principal = current_principal()
    return {"caller": principal.sub, "organization": principal.org_id}
