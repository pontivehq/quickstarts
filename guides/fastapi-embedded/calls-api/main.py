import json
import os
from html import escape
from typing import Annotated, Any

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Response
from fastapi.responses import HTMLResponse, RedirectResponse
from pontive import Api, ServerAuth, Session
from pontive.fastapi import PontiveMiddleware, get_session, require_session

load_dotenv(".env.local")

# Configured from the PONTIVE_* variables. People sign in on your own /login
# and /signup pages; sign-in also asks for your API's read scope, so the
# session's access token is addressed to it.
auth = ServerAuth(
    api=Api(resource=os.environ["PONTIVE_API_IDENTIFIER"], scopes=["read"]),
    sign_in_path="/login",
    sign_up_path="/signup",
)

app = FastAPI()
# Serves /api/auth/login, /api/auth/callback and /api/auth/logout, carries the
# widgets' calls under /api/auth/v1/frontend, and keeps the session current.
app.add_middleware(PontiveMiddleware, auth=auth)

# Loads the widgets and the browser SDK, which holds no session here: it only
# runs the flow, which ends in a code for /api/auth/callback.
WIDGET_SCRIPT = """<script type="module">
  import { loadWebComponents } from "https://cdn.jsdelivr.net/npm/@pontive/pontkit-loader@1.33.37/+esm";
  import { Auth } from "https://cdn.jsdelivr.net/npm/@pontive/oidc-client@1.17.5/+esm";

  const props = JSON.parse(document.getElementById("pontive-props").textContent);
  await loadWebComponents({ domain: props.domain });
  Object.assign(document.getElementById("pontive"), props, { sdk: Auth });
</script>"""


# A page with one of the widgets, inside the provider with the server's props.
def widget_page(tag: str, error: str | None = None) -> HTMLResponse:
    props = json.dumps(auth.provider_props().to_dict()).replace("<", "\\u003c")
    note = f"<p>Sign-in failed: {escape(error)}</p>" if error else ""
    return HTMLResponse(
        f'{note}<pont-provider id="pontive"><{tag}></{tag}></pont-provider>'
        f'<script type="application/json" id="pontive-props">{props}</script>{WIDGET_SCRIPT}'
    )


@app.get("/", response_class=HTMLResponse)
async def home(session: Annotated[Session | None, Depends(get_session)]) -> str:
    if session is None:
        return '<a href="/login">Sign in</a>'
    return (
        f"<p>Signed in as {escape(session.user.email or session.user.id)}</p>"
        '<p><a href="/account">Account</a></p>'
        '<form method="post" action="/api/auth/logout"><button>Sign out</button></form>'
    )


# Your sign-in page: a failed sign-in comes back here with ?error=.
@app.get("/login")
async def login(session: Annotated[Session | None, Depends(get_session)], error: str | None = None) -> Response:
    if session is not None:
        return RedirectResponse("/")
    return widget_page("pont-signin", error)


# Your sign-up page.
@app.get("/signup")
async def signup(session: Annotated[Session | None, Depends(get_session)]) -> Response:
    if session is not None:
        return RedirectResponse("/")
    return widget_page("pont-signup")


# Signed in only: a page load is sent to sign in and back, anything else gets a 401.
@app.get("/account")
async def account(session: Annotated[Session, Depends(require_session)]) -> dict[str, Any]:
    # Your API, called as the signed-in user.
    async with httpx.AsyncClient() as client:
        answer = await client.get(
            f"{os.environ['API_URL']}/api/data",
            headers={"Authorization": f"Bearer {session.access_token}"},
        )
    return {
        "user": {"id": session.user.id, "email": session.user.email},
        "api": answer.json() if answer.is_success else {"status": answer.status_code},
    }
