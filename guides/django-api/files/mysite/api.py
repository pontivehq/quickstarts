import os

from django.http import JsonResponse
from pontive import ResourceServer
from pontive.django import require_bearer

# Checks access tokens issued for this API: their signature, issuer, audience and expiry.
resource_server = ResourceServer(issuer=os.environ["PONTIVE_ISSUER"], resource=os.environ["PONTIVE_API_IDENTIFIER"])


# No token or a bad one: 401. A token without the read scope: 403.
@require_bearer(resource_server, scopes=["read"])
def data(request):
    principal = request.principal
    return JsonResponse({"caller": principal.sub, "organization": principal.org_id})
