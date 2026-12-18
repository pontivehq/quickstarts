import os
from html import escape
from typing import Any

import httpx
from dotenv import load_dotenv
from flask import Flask
from pontive import Api, ServerAuth
from pontive.flask import Pontive, current_session, login_required

load_dotenv(".env.local")

app = Flask(__name__)
# Serves /api/auth/login, /api/auth/callback and /api/auth/logout, and keeps the session current.
# Configured from the PONTIVE_* variables. Sign-in also asks for your API's
# read scope, so the session's access token is addressed to it.
Pontive(app, ServerAuth(api=Api(resource=os.environ["PONTIVE_API_IDENTIFIER"], scopes=["read"])))


@app.get("/")
def home() -> str:
    session = current_session()
    if session is None:
        return '<form action="/api/auth/login"><button>Sign in</button></form>'
    return (
        f"<p>Signed in as {escape(session.user.email or session.user.id)}</p>"
        '<p><a href="/account">Account</a></p>'
        '<form method="post" action="/api/auth/logout"><button>Sign out</button></form>'
    )


# Signed in only: a page load is sent to sign in and back, anything else gets a 401.
@app.get("/account")
@login_required
def account() -> dict[str, Any]:
    session = current_session()
    assert session is not None
    # Your API, called as the signed-in user.
    answer = httpx.get(
        f"{os.environ['API_URL']}/api/data",
        headers={"Authorization": f"Bearer {session.access_token}"},
    )
    return {
        "user": {"id": session.user.id, "email": session.user.email},
        "api": answer.json() if answer.is_success else {"status": answer.status_code},
    }
