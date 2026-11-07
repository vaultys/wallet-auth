import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import session from "express-session";
import { Passport } from "passport";
import { VaultysIDStrategy } from "@vaultys/passport";
import { WalletAuthServer } from "@vaultys/wallet-auth/server";

const dist = fileURLToPath(new URL("../direct/dist/", import.meta.url));
const walletHeaders = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const attemptId = /^[A-Za-z0-9_-]{32}$/;

export function createDemo({ origin, identity, sessionSecret, peerHost }) {
  const app = express();
  const passport = new Passport();
  const secure = origin.startsWith("https:");
  const verifier = new WalletAuthServer({
    identity, origin, peerHost, allowLocalhost: true, name: "VaultysID Passport demo",
  });

  passport.use(new VaultysIDStrategy({
    getBrowserSession: (req) => req.session.walletBinding ?? null,
    consume: (id, binding) => verifier.consume(id, binding),
    // Demo policy. A real app maps the verified DID to an allowed local user.
    resolveUser: (wallet) => ({ id: wallet.did, publicId: wallet.publicId }),
  }));
  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser((id, done) => done(null, { id }));

  app.disable("x-powered-by");
  if (secure) app.set("trust proxy", "loopback");
  app.use("/assets", express.static(dist + "assets"));
  app.get("/", (_req, res) => res.sendFile(dist + "index.html"));

  app.options(["/.well-known/vaultys.json", "/api/auth/connect/:registration"], (_req, res) => {
    res.set(walletHeaders).sendStatus(204);
  });
  app.get("/.well-known/vaultys.json", async (_req, res) => {
    res.set(walletHeaders).json(await verifier.wellKnown());
  });
  app.post("/api/auth/connect/:registration", express.text({ type: "text/plain", limit: 256_000 }), async (req, res) => {
    const { registration } = req.params;
    if (!/^[a-f0-9]{64}$/.test(registration) || typeof req.body !== "string") {
      return res.set(walletHeaders).type("text/plain").send("AA==");
    }
    const reply = await verifier.walletFrame(registration, req.body);
    res.set(walletHeaders).type("text/plain").send(reply);
  });

  const browser = express.Router();
  browser.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && req.get("origin") !== origin) {
      return res.status(403).json({ error: "Origin mismatch" });
    }
    next();
  });
  browser.use(express.json({ limit: "4kb" }));
  browser.use(session({
    name: secure ? "__Host-vaultys_passport" : "vaultys_passport",
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { secure, httpOnly: true, sameSite: "strict", path: "/", maxAge: 30 * 60_000 },
  }));
  browser.use(passport.initialize(), passport.session());

  browser.get("/session", (req, res) => {
    res.json({ did: req.user?.id ?? null, enrolled: Boolean(req.session.walletPublicId) });
  });
  browser.post("/start", async (req, res) => {
    const mode = req.body?.mode;
    if (!["https", "peerjs", "code", "peer-code"].includes(mode)) {
      return res.status(400).json({ error: "Unknown sign-in mode" });
    }
    const enrolledWalletId = req.session.walletPublicId;
    if ((mode === "code" || mode === "peer-code") && !enrolledWalletId) {
      return res.status(400).json({ error: "Connect a wallet before using a code" });
    }
    const browserSession = req.session.walletBinding ??= randomBytes(32).toString("base64url");
    res.json(await verifier.start({ browserSession, mode, enrolledWalletId }));
  });

  function withAttempt(req, res, next) {
    if (!req.session.walletBinding) return res.status(401).json({ error: "Browser session expired" });
    if (typeof req.body?.id !== "string" || !attemptId.test(req.body.id)) {
      return res.status(400).json({ error: "Invalid attempt ID" });
    }
    next();
  }
  browser.post("/status", withAttempt, (req, res) => {
    res.json({ status: verifier.status(req.body.id, req.session.walletBinding) });
  });
  browser.post("/cancel", withAttempt, (req, res) => {
    verifier.cancel(req.body.id, req.session.walletBinding);
    res.json({});
  });
  browser.post("/finish", withAttempt, (req, res, next) => {
    req.body.attemptId = req.body.id;
    passport.authenticate("vaultysid", (error, user, _info, status) => {
      if (error) return next(error);
      if (!user) return res.status(status ?? 401).json({ error: "Wallet sign-in could not be completed" });
      req.logIn(user, (loginError) => {
        if (loginError) return next(loginError);
        // Passport regenerated the browser session. Save enrollment to its new session.
        req.session.walletPublicId = user.publicId;
        res.json({ did: user.id });
      });
    })(req, res, next);
  });
  browser.post("/logout", (req, res, next) => {
    const enrolledWalletId = req.session.walletPublicId;
    req.logout((error) => {
      if (error) return next(error);
      if (enrolledWalletId) req.session.walletPublicId = enrolledWalletId;
      res.json({});
    });
  });
  app.use("/api/demo", browser);

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
    res.status(status).json({ error: "Wallet request failed" });
  });
  return app;
}
