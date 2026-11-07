"""Server-side client for the private VaultysID verifier."""

import json
import re
from typing import Literal, NotRequired, TypedDict, cast
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

Mode = Literal["https", "peerjs", "code", "peer-code"]
Status = Literal["waiting", "exchanging", "verified", "refused", "expired"]


class Metadata(TypedDict):
    serverId: str
    signature: str
    timestamp: int


class PeerChannel(TypedDict):
    host: str
    peerId: str
    endpoint: str


class Attempt(TypedDict):
    id: str
    expiresAt: int
    url: NotRequired[str]
    qr: NotRequired[str]
    code: NotRequired[str]
    peer: NotRequired[PeerChannel]


class VerifiedWallet(TypedDict):
    did: str
    publicId: str


class VerifierError(RuntimeError):
    """The verifier could not complete the request."""


class _NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Verifier:
    def __init__(self, base_url: str, token: str, timeout: float = 10):
        url = urlsplit(base_url)
        local_http = url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1", "::1"}
        if (
            not url.hostname or url.username is not None or url.password is not None
            or url.query or url.fragment or (url.scheme != "https" and not local_http)
        ):
            raise ValueError("Use an HTTPS verifier URL or a local HTTP verifier.")
        if not re.fullmatch(r"[A-Za-z0-9_-]{43,}", token):
            raise ValueError("Configure a random verifier token.")
        self._base_url = base_url.rstrip("/")
        self._authorization = f"Bearer {token}"
        self._timeout = timeout
        self._opener = build_opener(_NoRedirects())

    def metadata(self) -> Metadata:
        return cast(Metadata, self._request("/v1/metadata"))

    def start(self, browser_session: str, mode: Mode = "https", enrolled_wallet_id: str | None = None) -> Attempt:
        body = {"browserSession": browser_session, "mode": mode}
        if enrolled_wallet_id is not None:
            body["enrolledWalletId"] = enrolled_wallet_id
        return cast(Attempt, self._request("/v1/attempt", body))

    def status(self, attempt_id: str, browser_session: str) -> Status:
        return cast(Status, self._attempt(attempt_id, browser_session, "status")["status"])

    def consume(self, attempt_id: str, browser_session: str) -> VerifiedWallet | None:
        return cast(VerifiedWallet | None, self._attempt(attempt_id, browser_session, "consume")["wallet"])

    def cancel(self, attempt_id: str, browser_session: str) -> None:
        self._attempt(attempt_id, browser_session, "cancel")

    def wallet_frame(self, registration: str, frame: str) -> str:
        if not re.fullmatch(r"[a-f0-9]{64}", registration):
            raise ValueError("Invalid wallet channel.")
        return cast(str, self._request(f"/v1/frame/{registration}", {"frame": frame})["reply"])

    def _attempt(self, attempt_id: str, browser_session: str, action: str) -> dict:
        if not re.fullmatch(r"[A-Za-z0-9_-]{32}", attempt_id):
            raise ValueError("Invalid attempt ID.")
        return self._request(f"/v1/attempt/{attempt_id}/{action}", {"browserSession": browser_session})

    def _request(self, path: str, body: dict | None = None) -> dict:
        headers = {"Authorization": self._authorization, "Accept": "application/json"}
        if body is not None:
            headers["Content-Type"] = "application/json"
        request = Request(
            self._base_url + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers=headers,
        )
        try:
            with self._opener.open(request, timeout=self._timeout) as response:
                result = json.load(response)
        except HTTPError as error:
            error.close()
            raise VerifierError(f"Verifier request failed (HTTP {error.code}).") from error
        except (OSError, ValueError) as error:
            raise VerifierError("Could not read the verifier response.") from error
        if not isinstance(result, dict):
            raise VerifierError("Invalid verifier response.")
        return result
