import os

import httpx
from django.contrib.auth.decorators import login_not_required
from django.shortcuts import redirect, render
from pontive.django import get_auth, get_session


# The home page is public: LoginRequiredMiddleware signs every other view in.
@login_not_required
def home(request):
    return render(request, "home.html")


# A page with one of the widgets, inside the provider with the server's props.
def widget_page(request, widget):
    if request.user.is_authenticated:
        return redirect("/")
    props = get_auth().provider_props().to_dict()
    return render(request, "widget.html", {"widget": widget, "props": props, "error": request.GET.get("error")})


# Your sign-in page: a failed sign-in comes back here with ?error=.
@login_not_required
def login(request):
    return widget_page(request, "signin")


# Your sign-up page.
@login_not_required
def signup(request):
    return widget_page(request, "signup")


def account(request):
    # Your API, called as the signed-in user.
    answer = httpx.get(
        f"{os.environ['API_URL']}/api/data",
        headers={"Authorization": f"Bearer {get_session(request).access_token}"},
    )
    api = answer.json() if answer.is_success else {"status": answer.status_code}
    return render(request, "account.html", {"api": api})
