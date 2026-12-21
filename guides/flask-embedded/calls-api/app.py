import os
from html import escape
from typing import Any

import httpx
from dotenv import load_dotenv
from flask import Flask, redirect, render_template_string, request
from pontive import Api, ServerAuth
from pontive.flask import Pontive, current_session, login_required
from werkzeug.wrappers import Response

load_dotenv(".env.local")

# Configured from the PONTIVE_* variables. People sign in on your own /login
# and /signup pages; sign-in also asks for your API's read scope, so the
# session's access token is addressed to it.
auth = ServerAuth(
    api=Api(resource=os.environ["PONTIVE_API_IDENTIFIER"], scopes=["read"]),
    sign_in_path="/login",
    sign_up_path="/signup",
)

app = Flask(__name__)
# Serves /api/auth/login, /api/auth/callback and /api/auth/logout, carries the
# widgets' calls under /api/auth/v1/frontend, and keeps the session current.
Pontive(app, auth)

# A page with one of the widgets, inside the provider with the server's props.
# The browser SDK holds no session here: it only runs the flow, which ends in a
# code for /api/auth/callback. tojson escapes the props for the page.
WIDGET_PAGE = """{% if error %}<p>Sign-in failed: {{ error }}</p>{% endif %}
<pont-provider id="pontive">
  {% if widget == "signup" %}<pont-signup></pont-signup>{% else %}<pont-signin></pont-signin>{% endif %}
</pont-provider>
<script type="module">
  import { loadWebComponents } from "https://cdn.jsdelivr.net/npm/@pontive/pontkit-loader@1.33.39/+esm";
  import { Auth } from "https://cdn.jsdelivr.net/npm/@pontive/oidc-client@1.17.6/+esm";

  const props = {{ props | tojson }};
  await loadWebComponents({ domain: props.domain });
  Object.assign(document.getElementById("pontive"), props, { sdk: Auth });
</script>
"""


def widget_page(widget: str) -> str | Response:
    if current_session() is not None:
        return redirect("/")
    return render_template_string(
        WIDGET_PAGE, widget=widget, props=auth.provider_props().to_dict(), error=request.args.get("error")
    )


@app.get("/")
def home() -> str:
    session = current_session()
    if session is None:
        return '<a href="/login">Sign in</a>'
    return (
        f"<p>Signed in as {escape(session.user.email or session.user.id)}</p>"
        '<p><a href="/account">Account</a></p>'
        '<form method="post" action="/api/auth/logout"><button>Sign out</button></form>'
    )


# Your sign-in page: a failed sign-in comes back here with ?error=.
@app.get("/login")
def login() -> str | Response:
    return widget_page("signin")


# Your sign-up page.
@app.get("/signup")
def signup() -> str | Response:
    return widget_page("signup")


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
