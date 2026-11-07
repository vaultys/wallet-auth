"""Run the existing wallet demo UI on a FastAPI backend."""

import asyncio
import json
import os
import re
import secrets
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from vaultys_wallet_auth import VerifiedWallet, Verifier, VerifierError

origin = os.environ.get("APP_ORIGIN", "http://localhost:8081")
secure = origin.startswith("https://")
cookie = "__Host-vaultys_fastapi" if secure else "vaultys_fastapi"
verifier = Verifier(
    os.environ.get("VAULTYS_VERIFIER_URL", "http://localhost:4180"),
    os.environ["VAULTYS_VERIFIER_TOKEN"],
)
dist = Path(__file__).resolve().parents[1] / "direct" / "dist"
no_store = {"Cache-Control": "no-store"}
wallet_headers = {
    **no_store,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
}


@dataclass
class Browser:
    expires: float
    wallet: VerifiedWallet | None = None
    signed_in_until: float = 0
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


app = FastAPI()
app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")
browsers: dict[str, Browser] = {}


def current_browser(request: Request) -> tuple[str | None, Browser | None]:
    binding = request.cookies.get(cookie)
    browser = browsers.get(binding) if binding else None
    if browser and browser.expires > time.monotonic():
        return binding, browser
    return None, None


async def read_bounded(request: Request, limit: int) -> bytes:
    body = bytearray()
    async for part in request.stream():
        if len(body) + len(part) > limit:
            raise HTTPException(status_code=413)
        body.extend(part)
    return bytes(body)


@app.exception_handler(VerifierError)
async def verifier_unavailable(request: Request, error: VerifierError):
    return JSONResponse({"error": "Wallet verifier request failed"}, status_code=502, headers=no_store)


@app.get("/", include_in_schema=False)
async def index():
    return FileResponse(dist / "index.html", headers=no_store)


@app.options("/.well-known/vaultys.json")
@app.options("/api/auth/connect/{registration}")
async def wallet_preflight():
    return Response(status_code=204, headers=wallet_headers)


@app.get("/.well-known/vaultys.json")
def metadata():
    return JSONResponse(verifier.metadata(), headers=wallet_headers)


@app.post("/api/auth/connect/{registration}")
async def wallet_frame(registration: str, request: Request):
    if not re.fullmatch(r"[a-f0-9]{64}", registration):
        raise HTTPException(status_code=404)
    data = await read_bounded(request, 256_000)
    try:
        frame = data.decode("ascii")
    except UnicodeDecodeError as error:
        raise HTTPException(status_code=400) from error
    reply = await run_in_threadpool(verifier.wallet_frame, registration, frame)
    return PlainTextResponse(reply, headers=wallet_headers)


@app.get("/api/demo/session")
async def session(request: Request):
    _, browser = current_browser(request)
    wallet = browser.wallet if browser else None
    did = wallet["did"] if wallet and browser and browser.signed_in_until > time.monotonic() else None
    return JSONResponse({"did": did, "enrolled": wallet is not None}, headers=no_store)


@app.post("/api/demo/{action}")
async def demo(action: Literal["start", "status", "finish", "cancel", "logout"], request: Request):
    if request.headers.get("origin") != origin:
        raise HTTPException(status_code=403, detail="Origin mismatch")
    try:
        body = json.loads(await read_bounded(request, 4096))
    except ValueError as error:
        raise HTTPException(status_code=400, detail="Invalid request") from error
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Invalid request")

    binding, browser = current_browser(request)
    if action == "start":
        mode = body.get("mode")
        if mode not in ("https", "peerjs", "code", "peer-code"):
            raise HTTPException(status_code=400, detail="Unknown sign-in mode")

        new_browser = browser is None
        if new_browser:
            now = time.monotonic()
            for expired in [key for key, value in browsers.items() if value.expires <= now]:
                del browsers[expired]
            if len(browsers) >= 1_000:
                raise HTTPException(status_code=429)
            binding = secrets.token_urlsafe(32)
            browser = Browser(expires=now + 86_400)
            browsers[binding] = browser

        assert binding is not None and browser is not None
        async with browser.lock:
            enrolled = browser.wallet
            if mode in ("code", "peer-code") and enrolled is None:
                return JSONResponse({"error": "Connect a wallet before using a code"}, status_code=400, headers=no_store)
            attempt = await run_in_threadpool(verifier.start, binding, mode, enrolled["publicId"] if enrolled else None)
        response = JSONResponse(attempt, headers=no_store)
        if new_browser:
            response.set_cookie(cookie, binding, max_age=86_400, secure=secure, httponly=True, samesite="strict")
        return response

    if browser is None or binding is None:
        return JSONResponse({"error": "Browser session expired"}, status_code=401, headers=no_store)
    async with browser.lock:
        if action == "logout":
            browser.signed_in_until = 0
            return JSONResponse({}, headers=no_store)

        attempt_id = body.get("id")
        if not isinstance(attempt_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{32}", attempt_id):
            raise HTTPException(status_code=400, detail="Invalid attempt ID")
        if action == "status":
            status = await run_in_threadpool(verifier.status, attempt_id, binding)
            return JSONResponse({"status": status}, headers=no_store)
        if action == "cancel":
            await run_in_threadpool(verifier.cancel, attempt_id, binding)
            return JSONResponse({}, headers=no_store)

        wallet = await run_in_threadpool(verifier.consume, attempt_id, binding)
        if wallet is None:
            return JSONResponse({"error": "Sign-in attempt is unavailable"}, status_code=409, headers=no_store)
        # Demo policy. A real application maps this verified DID to an allowed user.
        browser.wallet = wallet
        browser.signed_in_until = time.monotonic() + 1800
        return JSONResponse({"did": wallet["did"]}, headers=no_store)
