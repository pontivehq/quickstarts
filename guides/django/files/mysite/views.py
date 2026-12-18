from django.contrib.auth.decorators import login_not_required
from django.shortcuts import render


# The home page is public: LoginRequiredMiddleware signs every other view in.
@login_not_required
def home(request):
    return render(request, "home.html")


def account(request):
    return render(request, "account.html")
