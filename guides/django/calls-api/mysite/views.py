import os

import httpx
from django.contrib.auth.decorators import login_not_required
from django.shortcuts import render
from pontive.django import get_session


# The home page is public: LoginRequiredMiddleware signs every other view in.
@login_not_required
def home(request):
    return render(request, "home.html")


def account(request):
    # Your API, called as the signed-in user.
    answer = httpx.get(
        f"{os.environ['API_URL']}/api/data",
        headers={"Authorization": f"Bearer {get_session(request).access_token}"},
    )
    api = answer.json() if answer.is_success else {"status": answer.status_code}
    return render(request, "account.html", {"api": api})
