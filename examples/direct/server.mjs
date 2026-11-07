import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { VaultysId } from "@vaultys/id";
import { WalletAuthServer } from "@vaultys/wallet-auth/server";

const port = Number(process.env.PORT ?? "4173");
const origin = process.env.APP_ORIGIN ?? `http://localhost:${port}`;
const secretFile = new URL(".wallet-auth-secret", import.meta.url);
let secret = process.env.VAULTYS_APP_SECRET;
if (!secret) {
  try {
    secret = (await readFile(secretFile, "utf8")).trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    secret = (await VaultysId.generateMachine()).getSecret("base64");
    await writeFile(secretFile, secret, { mode: 0o600, flag: "wx" });
  }
}
const verifier = new WalletAuthServer({
  identity: VaultysId.fromSecret(secret, "base64"),
  origin,
  name: "VaultysID SDK demo",
  peerHost: process.env.PEERJS_HOST,
  allowLocalhost: true,
});

const secure = origin.startsWith("https:") ? "; Secure" : "";
const browsers = new Map();
const browserLifetime = 24 * 60 * 60_000;
const sessionLifetime = 30 * 60_000;
let codeWindow = 0;
let codeCalls = 0;

function getBrowser(req) {
  const token = /(?:^|; )wallet_demo=([a-zA-Z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1];
  const browser = browsers.get(token);
  return browser?.expiresAt > Date.now() ? { token, browser } : {};
}

function createBrowser(res) {
  const now = Date.now();
  for (const [token, browser] of browsers) {
    if (browser.expiresAt <= now) browsers.delete(token);
  }
  if (browsers.size >= 1_000) throw new Error("Too many demo browser sessions");
  const token = randomBytes(32).toString("base64url");
  const browser = { expiresAt: now + browserLifetime };
  browsers.set(token, browser);
  res.setHeader("set-cookie", `wallet_demo=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400${secure}`);
  return { token, browser };
}

function send(res, status, data, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
}

async function readBody(req, max = 4096) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new Error("Request is too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const types = {
  html: "text/html; charset=utf-8",
  js: "application/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
};

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, origin);
    const frame = /^\/api\/auth\/connect\/([0-9a-f]{64})$/.exec(pathname);
    const isWalletRoute = pathname === "/.well-known/vaultys.json" || pathname === "/api/auth/code" || frame;
    if (isWalletRoute) {
      res.setHeader("access-control-allow-origin", "*");
      res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
      res.setHeader("access-control-allow-headers", "content-type");
      if (req.method === "OPTIONS") return send(res, 204, "");
    }
    if (req.method === "GET" && pathname === "/.well-known/vaultys.json") {
      return send(res, 200, await verifier.wellKnown());
    }
    if (req.method === "POST" && frame) {
      const reply = await verifier.walletFrame(frame[1], await readBody(req, 256_000));
      return send(res, 200, reply, "text/plain; charset=utf-8");
    }
    if (req.method === "POST" && pathname === "/api/auth/code") {
      const now = Date.now();
      if (now >= codeWindow) {
        codeWindow = now + 60_000;
        codeCalls = 0;
      }
      if (++codeCalls > 120) return send(res, 429, { error: "Too many code lookups" });
      const body = JSON.parse(await readBody(req));
      const resolved = verifier.resolveCode(body?.did, body?.key);
      return resolved ? send(res, 200, resolved) : send(res, 404, { error: "Unknown or expired code" });
    }
    if (pathname.startsWith("/api/demo/")) {
      if (req.method === "POST" && req.headers.origin !== origin) {
        return send(res, 403, { error: "Origin mismatch" });
      }
      const existing = getBrowser(req);
      if (req.method === "GET" && pathname === "/api/demo/session") {
        return send(res, 200, {
          did: existing.browser?.sessionUntil > Date.now() ? existing.browser.wallet.did : null,
          enrolled: Boolean(existing.browser?.wallet),
        });
      }
      if (req.method !== "POST") return send(res, 404, { error: "Not found" });
      if (pathname === "/api/demo/start") {
        const { mode } = JSON.parse(await readBody(req));
        const { token, browser } = existing.browser ? existing : createBrowser(res);
        const attempt = await verifier.start({ mode, browserSession: token, enrolledWalletId: browser.wallet?.publicId });
        return send(res, 200, attempt);
      }
      if (!existing.browser) return send(res, 401, { error: "Browser session expired" });
      const { token, browser } = existing;
      const { id } = JSON.parse(await readBody(req));
      if (pathname === "/api/demo/status") return send(res, 200, { status: verifier.status(id, token) });
      if (pathname === "/api/demo/finish") {
        const wallet = verifier.consume(id, token);
        if (!wallet) return send(res, 409, { error: "Sign-in attempt is unavailable" });
        browser.wallet = wallet;
        browser.sessionUntil = Date.now() + sessionLifetime;
        return send(res, 200, { did: wallet.did });
      }
      if (pathname === "/api/demo/cancel") {
        verifier.cancel(id, token);
        return send(res, 200, {});
      }
      if (pathname === "/api/demo/logout") {
        delete browser.sessionUntil;
        return send(res, 200, {});
      }
    }
    const file = pathname === "/" ? "index.html" : /^\/assets\/[\w.-]+$/.test(pathname) ? pathname.slice(1) : null;
    if (req.method === "GET" && file) {
      const data = await readFile(new URL(`dist/${file}`, import.meta.url)).catch(() => null);
      if (data) return send(res, 200, data, types[file.split(".").at(-1)] ?? "application/octet-stream");
    }
    send(res, 404, { error: "Not found" });
  } catch (error) {
    if (!res.headersSent) send(res, 400, { error: error instanceof Error ? error.message : "Request failed" });
    else res.end();
  }
});

server.listen(port, "localhost", () => process.stdout.write(`VaultysID demo at ${origin}\n`));
