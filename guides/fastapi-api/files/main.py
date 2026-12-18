import os
from typing import Annotated

from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from pontive import Principal, ResourceServer
from pontive.fastapi import add_resource_server, require_bearer

load_dotenv(".env.local")

# Checks access tokens issued for this API: their signature, issuer, audience and expiry.
api = ResourceServer(issuer=os.environ["PONTIVE_ISSUER"], resource=os.environ["PONTIVE_API_IDENTIFIER"])

app = FastAPI()
add_resource_server(app, api)  # the API's metadata, and OAuth's error answers


# No token or a bad one: 401. A token without the read scope: 403.
@app.get("/api/data")
async def data(principal: Annotated[Principal, Depends(require_bearer(api, scopes=["read"]))]) -> dict[str, str | None]:
    return {"caller": principal.sub, "organization": principal.org_id}
