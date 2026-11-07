import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "../../../../auth";
import { linkWallet, revokeWallet } from "../../../../accounts";
import { appOrigin, browserCookie, browserSession, directMode, walletServer } from "../../../../wallet";

const noStore = { "Cache-Control": "no-store" };
const attemptId = /^[A-Za-z0-9_-]{32}$/;

async function scope(request: NextRequest, browser: string) {
  const query = request.nextUrl.searchParams;
  const purpose = query.get("purpose");
  if (!purpose) return { binding: browser, purpose: "sign-in" } as const;

  const session = await auth();
  const identity = session?.walletIdentity;
  if (!identity?.walletDid || !identity.loginId) return null;
  const account = identity.subject;
  const did = identity.walletDid;
  const confirmation = `confirm:${browser}:${identity.loginId}`;
  if (purpose === "confirm") return { binding: confirmation, purpose, account, did } as const;

  const target = query.get("target") ?? "";
  if (purpose === "link" && attemptId.test(target)) {
    return { binding: `link:${confirmation}:${target}`, purpose, account, did, confirmation, target } as const;
  }
  if (purpose === "revoke" && /^did:vaultys:[a-f0-9]{40}$/.test(target) && target !== did) {
    return { binding: `revoke:${confirmation}:${target}`, purpose, account, did, target } as const;
  }
  return null;
}

export async function POST(request: NextRequest) {
  if (!directMode()) return new Response(null, { status: 404 });
  const origin = appOrigin();
  if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });

  const mode = request.nextUrl.searchParams.get("mode");
  if (mode !== "https" && mode !== "peerjs") return new Response(null, { status: 400 });
  const existing = browserSession(request);
  const browser = existing ?? randomBytes(32).toString("base64url");
  const operation = await scope(request, browser);
  if (!operation) return new Response(null, { status: 403 });

  const verifier = walletServer();
  if (operation.purpose === "link" && verifier.status(operation.target, operation.confirmation) !== "verified") {
    return new Response(null, { status: 403 });
  }
  const expectedDid = operation.purpose === "confirm" || operation.purpose === "revoke" ? operation.did : undefined;
  const attempt = await verifier.start({ browserSession: operation.binding, mode, expectedDid });
  const response = NextResponse.json(attempt, { headers: noStore });
  if (!existing) {
    response.cookies.set(browserCookie(), browser, {
      httpOnly: true, secure: origin.startsWith("https:"), sameSite: "strict", path: "/", maxAge: 3600,
    });
  }
  return response;
}

async function requestAttempt(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  const browser = browserSession(request);
  if (!id || !attemptId.test(id) || !browser) return null;
  const operation = await scope(request, browser);
  return operation ? { id, operation } : null;
}

export async function GET(request: NextRequest) {
  if (!directMode()) return new Response(null, { status: 404 });
  const result = await requestAttempt(request);
  const status = result ? walletServer().status(result.id, result.operation.binding) : "expired";
  return Response.json({ status }, { headers: noStore });
}

export async function DELETE(request: NextRequest) {
  if (!directMode()) return new Response(null, { status: 404 });
  if (request.headers.get("origin") !== appOrigin()) return new Response(null, { status: 403 });
  const result = await requestAttempt(request);
  if (result) walletServer().cancel(result.id, result.operation.binding);
  return new Response(null, { status: 204 });
}

export async function PATCH(request: NextRequest) {
  if (!directMode()) return new Response(null, { status: 404 });
  if (request.headers.get("origin") !== appOrigin()) return new Response(null, { status: 403 });
  const result = await requestAttempt(request);
  if (!result || result.operation.purpose === "sign-in" || result.operation.purpose === "confirm") return new Response(null, { status: 403 });
  const { id, operation } = result;
  const verifier = walletServer();

  const wallet = verifier.consume(id, operation.binding);
  if (!wallet) return new Response(null, { status: 403 });
  if (operation.purpose === "link") {
    const proof = verifier.consume(operation.target, operation.confirmation);
    if (proof?.did !== operation.did) return new Response(null, { status: 403 });
    if (!linkWallet(operation.account, operation.did, wallet.did)) {
      return Response.json({ error: "This wallet is already linked or has been revoked." }, { status: 409 });
    }
  } else {
    if (wallet.did !== operation.did) return new Response(null, { status: 403 });
    if (!revokeWallet(operation.account, operation.did, operation.target)) return new Response(null, { status: 409 });
  }
  return new Response(null, { status: 204 });
}
