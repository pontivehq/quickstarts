from html import escape
from typing import Annotated

from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi.responses import HTMLResponse
from pontive import ServerAuth, Session
from pontive.fastapi import PontiveMiddleware, get_session, require_session

load_dotenv(".env.local")

app = FastAPI()
# Serves /api/auth/login, /api/auth/callback and /api/auth/logout, and keeps the session current.
app.add_middleware(PontiveMiddleware, auth=ServerAuth())  # configured from the PONTIVE_* variables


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
async def account(session: Annotated[Session, Depends(require_session)]) -> dict[str, str | None]:
    return {"id": session.user.id, "email": session.user.email}
