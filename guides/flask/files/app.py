from html import escape

from dotenv import load_dotenv
from flask import Flask
from pontive import ServerAuth
from pontive.flask import Pontive, current_session, login_required

load_dotenv(".env.local")

app = Flask(__name__)
# Serves /api/auth/login, /api/auth/callback and /api/auth/logout, and keeps the session current.
Pontive(app, ServerAuth())  # configured from the PONTIVE_* variables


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
def account() -> dict[str, str | None]:
    session = current_session()
    assert session is not None
    return {"id": session.user.id, "email": session.user.email}
