import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { appOrigin, browserCookie, browserSession, directMode, walletServer } from "../../../../wallet";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  if (!directMode()) return new Response(null, { status: 404 });
  const origin = appOrigin();
  if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });

  const mode = request.nextUrl.searchParams.get("mode");
  if (mode !== "https" && mode !== "peerjs") return new Response(null, { status: 400 });
  const existing = browserSession(request);
  const session = existing ?? randomBytes(32).toString("base64url");
  const attempt = await walletServer().start({ browserSession: session, mode });
  const response = NextResponse.json(attempt, { headers: noStore });
  if (!existing) {
    response.cookies.set(browserCookie(), session, {
      httpOnly: true, secure: origin.startsWith("https:"), sameSite: "strict", path: "/", maxAge: 3600,
    });
  }
  return response;
}

export function GET(request: NextRequest) {
  if (!directMode()) return new Response(null, { status: 404 });
  const id = request.nextUrl.searchParams.get("id");
  const session = browserSession(request);
  const status = id && session ? walletServer().status(id, session) : "expired";
  return Response.json({ status }, { headers: noStore });
}

export function DELETE(request: NextRequest) {
  if (!directMode()) return new Response(null, { status: 404 });
  if (request.headers.get("origin") !== appOrigin()) return new Response(null, { status: 403 });
  const id = request.nextUrl.searchParams.get("id");
  const session = browserSession(request);
  if (id && session) walletServer().cancel(id, session);
  return new Response(null, { status: 204 });
}
