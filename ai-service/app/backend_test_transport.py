"""Explicit opt-in transport for an owner-authorized, loopback test deployment."""

import json
import re
from datetime import UTC, datetime
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from pydantic import Field

from app.backend_contracts import PREFIX, HttpReply
from app.models import Model

ID = r"[0-9a-f-]{36}"
READS = {
    "GET": re.compile(
        PREFIX + rf"/(?:stores(?:/{ID})?|customer/products/[-\w.%]+(?:/availability)?"
        rf"|orders/{ID}/(?:tracking|return-eligibility))"
    ),
    "POST": re.compile(PREFIX + r"/(?:orders/preview|coupons/validate)"),
}


class TestAuthorization(Model):
    __test__ = False
    origin: str
    approval_reference: str = Field(min_length=1)
    expires_at: datetime


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class LoopbackTestTransport:
    def __init__(self, authorization: TestAuthorization):
        origin = urlsplit(authorization.origin)
        if (
            origin.scheme != "http"
            or origin.hostname not in ("127.0.0.1", "::1")
            or origin.port is None
            or origin.username is not None
            or origin.path
            or origin.query
            or origin.fragment
        ):
            raise ValueError("expected an explicit loopback test origin and port")
        self.authorization = authorization

    def __call__(self, method, path, *, query, body, headers, timeout, on_http_attempt=None):
        expiry = self.authorization.expires_at
        if expiry.tzinfo is None or expiry <= datetime.now(UTC):
            raise ValueError("test authorization expired")
        if method not in READS or not READS[method].fullmatch(path):
            raise ValueError("route outside read-only test contract")
        # Product detail is a variable path that overlaps named controller operations.
        slug = path.rsplit("/", 1)[-1].casefold()
        if slug in ("search", "search-history", ".", "..") or "%" in path:
            # The deployed catalog uses URL slugs; require plain unreserved characters here.
            raise ValueError("route outside read-only test contract")
        if set(headers) - {"Authorization"}:
            raise ValueError("unexpected request header")
        if not 0 < timeout <= 30:
            raise ValueError("invalid timeout")
        url = self.authorization.origin + path + ("?" + urlencode(query) if query else "")
        request = Request(
            url,
            method=method,
            headers={"Accept": "application/json", **headers},
            data=json.dumps(body).encode() if body is not None else None,
        )
        if body is not None:
            request.add_header("Content-Type", "application/json")
        opener = build_opener(ProxyHandler({}), NoRedirect())
        try:
            if on_http_attempt is not None:
                on_http_attempt()
            with opener.open(request, timeout=timeout) as response:
                raw = response.read(1_048_577)
                if len(raw) > 1_048_576:
                    return HttpReply(response.status, None)
                try:
                    return HttpReply(response.status, json.loads(raw))
                except UnicodeError, ValueError:
                    return HttpReply(response.status, None)
        except HTTPError as exc:
            with exc:
                return HttpReply(exc.code, None, exc.headers.get("Retry-After"))
        except URLError as exc:
            if isinstance(exc.reason, TimeoutError):
                raise TimeoutError from None
            raise OSError from None
