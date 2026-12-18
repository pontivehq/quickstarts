import os
from html import escape
from typing import Annotated, Any

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi.responses import HTMLResponse
from pontive import Api, ServerAuth, Session
from pontive.fastapi import PontiveMiddleware, get_session, require_session

load_dotenv(".env.local")

# Configured from the PONTIVE_* variables. Sign-in also asks for your API's
# read scope, so the session's access token is addressed to it.
auth = ServerAuth(api=Api(resource=os.environ["PONTIVE_API_IDENTIFIER"], scopes=["read"]))

app = FastAPI()
# Serves /api/auth/login, /api/auth/callback and /api/auth/logout, and keeps the session current.
app.add_middleware(PontiveMiddleware, auth=auth)


@app.get("/", response_class=HTMLResponse)
async def home(session: Annotated[Session | None, Depends(get_session)]) -> str:
    if session is None:
        return '<form action="/api/auth/login"><button>Sign in</button></form>'
    return (
        f"<p>Signed in as {escape(session.user.email or session.user.id)}</p>"
        '<p><a href="/account">Account</a></p>'
        '<form method="post" action="/api/auth/logout"><button>Sign out</button></form>'
    )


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
