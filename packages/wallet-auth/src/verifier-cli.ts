import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { VaultysId } from "@vaultys/id";
import QRCode from "qrcode";
import { WalletAuthServer, type StartMode } from "./server.js";

const { VAULTYS_APP_SECRET, APP_ORIGIN, VAULTYS_VERIFIER_TOKEN } = process.env;
if (!VAULTYS_APP_SECRET || !APP_ORIGIN || !VAULTYS_VERIFIER_TOKEN || !/^[A-Za-z0-9_-]{43,}$/.test(VAULTYS_VERIFIER_TOKEN)) {
  throw new Error("Set VAULTYS_APP_SECRET, APP_ORIGIN and a random VAULTYS_VERIFIER_TOKEN");
}
const verifier = new WalletAuthServer({
  identity: VaultysId.fromSecret(VAULTYS_APP_SECRET, "base64"),
  origin: APP_ORIGIN,
  allowLocalhost: true,
  name: process.env.VAULTYS_APP_NAME,
  peerHost: process.env.PEERJS_HOST,
});

const sha256 = (value: string) => createHash("sha256").update(value).digest();
const authorization = sha256(`Bearer ${VAULTYS_VERIFIER_TOKEN}`);
const port = Number(process.env.VERIFIER_PORT ?? 4180);
const bindingPattern = /^[A-Za-z0-9_-]{43,128}$/;

async function read(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 270_000) throw new Error("Request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

createServer(async (request, response) => {
  function json(status: number, value: object) {
    response.writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(JSON.stringify(value));
  }

  if (!timingSafeEqual(authorization, sha256(request.headers.authorization ?? ""))) {
    return json(401, { error: "Unauthorized" });
  }
  try {
    if (request.method === "GET" && request.url === "/v1/metadata") {
      return json(200, await verifier.wellKnown());
    }
    const frame = /^\/v1\/frame\/([a-f0-9]{64})$/.exec(request.url ?? "");
    const action = /^\/v1\/attempt\/([A-Za-z0-9_-]{32})\/(status|consume|cancel)$/.exec(request.url ?? "");
    if (request.method !== "POST" || (!frame && !action && request.url !== "/v1/attempt")) {
      return json(404, { error: "Not found" });
    }

    const body = await read(request);
    if (frame) {
      if (typeof body?.frame !== "string") return json(400, { error: "Invalid wallet frame" });
      return json(200, { reply: await verifier.walletFrame(frame[1], body.frame) });
    }
    if (typeof body?.browserSession !== "string" || !bindingPattern.test(body.browserSession)) {
      return json(400, { error: "Invalid browser binding" });
    }
    const { browserSession } = body;
    if (action) {
      const [, id, operation] = action;
      if (operation === "status") return json(200, { status: verifier.status(id, browserSession) });
      if (operation === "consume") return json(200, { wallet: verifier.consume(id, browserSession) });
      verifier.cancel(id, browserSession);
      return json(200, {});
    }

    const { mode = "https", enrolledWalletId } = body;
    if (!["https", "peerjs", "code", "peer-code"].includes(mode) ||
        (enrolledWalletId !== undefined && typeof enrolledWalletId !== "string")) {
      return json(400, { error: "Invalid sign-in mode or wallet" });
    }
    const attempt = await verifier.start({ browserSession, mode: mode as StartMode, enrolledWalletId });
    const qr = attempt.url ? await QRCode.toDataURL(attempt.url, { width: 320, margin: 2 }) : undefined;
    return json(200, { ...attempt, qr });
  } catch {
    return json(400, { error: "Verifier request failed" });
  }
}).listen(port, "localhost", () => {
  process.stdout.write(`Wallet verifier listening on http://localhost:${port}\n`);
});
