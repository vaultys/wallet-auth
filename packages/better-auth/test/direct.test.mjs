import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { Challenger, CryptoChannel, VaultysId, crypto } from "@vaultys/id";
import { WalletAuthServer } from "@vaultys/wallet-auth/server";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { vaultysID } from "../dist/index.js";

const origin = "https://app.example.com";
const { Buffer } = crypto;
const identity = await VaultysId.generateMachine();
const wallet = (await VaultysId.generatePerson()).toVersion(1);
const browser = randomBytes(32).toString("base64url");
const otherBrowser = randomBytes(32).toString("base64url");

async function fixture() {
  const verifier = new WalletAuthServer({ identity, origin });
  const linkedUsers = new Map();
  const auth = betterAuth({
    baseURL: origin,
    secret: randomBytes(32).toString("base64"),
    database: memoryAdapter({ user: [], session: [], account: [] }),
    logger: { disabled: true },
    plugins: [
      vaultysID({
        getBrowserSession: (request) => request.headers.get("cookie")?.match(/(?:^|; )browser=([\w-]{43})(?:;|$)/)?.[1] ?? null,
        consume: (id, binding) => verifier.consume(id, binding),
        resolveUserId: ({ did }) => linkedUsers.get(did) ?? null,
      }),
    ],
  });
  const { internalAdapter } = await auth.$context;
  const user = await internalAdapter.createUser({ name: "Demo user", email: "demo@example.test", emailVerified: false });
  linkedUsers.set(wallet.did, user.id);
  return { auth, verifier, user };
}

async function verifyAttempt(verifier, person) {
  const attempt = await verifier.start({ browserSession: browser });
  const invite = new URL(decodeURIComponent(new URL(attempt.url).hash.slice(1)));
  const key = invite.searchParams.get("key");
  const token = createHash("sha256").update(`vaultys-${key}-server`).digest("hex");
  const channelKey = Buffer.from(key, "hex");
  const challenger = new Challenger(person);
  challenger.createChallenge("p2p", "auth", 1, {});
  const send = async () => {
    const frame = CryptoChannel.encrypt(challenger.getCertificate(), channelKey).toString("base64");
    const reply = await verifier.walletFrame(token, frame);
    assert.notEqual(reply, "AA==");
    return CryptoChannel.decrypt(Buffer.from(reply, "base64"), channelKey);
  };
  await challenger.update(await send());
  await send();
  return attempt.id;
}

function signIn(auth, attemptId, browserCookie, requestOrigin = origin) {
  return auth.handler(new Request(origin + "/api/auth/sign-in/vaultysid", {
    method: "POST",
    headers: { origin: requestOrigin, "content-type": "application/json", cookie: `browser=${browserCookie}` },
    body: JSON.stringify({ attemptId }),
  }));
}

test("a verified WalletID attempt creates a Better Auth session for the linked user", async () => {
  const { auth, verifier, user } = await fixture();
  const waiting = await verifier.start({ browserSession: browser });
  assert.equal((await signIn(auth, waiting.id, browser)).status, 401);

  const id = await verifyAttempt(verifier, wallet);
  assert.equal((await signIn(auth, id, browser, "https://other.example.com")).status, 403);
  assert.equal((await signIn(auth, id, otherBrowser)).status, 401);
  const response = await signIn(auth, id, browser);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { userId: user.id });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await signIn(auth, id, browser)).status, 401);

  const setCookies = response.headers.getSetCookie();
  assert.ok(setCookies.some((cookie) => cookie.startsWith("__Secure-better-auth.session_token=") && /HttpOnly/.test(cookie)));
  const cookie = setCookies.map((entry) => entry.split(";")[0]).join("; ");
  const current = async () => {
    const result = await auth.handler(new Request(origin + "/api/auth/get-session", { headers: { cookie } }));
    return result.json();
  };
  assert.equal((await current()).user.id, user.id);
  const signedOut = await auth.handler(new Request(origin + "/api/auth/sign-out", {
    method: "POST", headers: { origin, cookie },
  }));
  assert.equal(signedOut.status, 200);
  assert.equal(await current(), null);
});

test("a wallet without an app account cannot sign in", async () => {
  const { auth, verifier } = await fixture();
  const unlinked = await VaultysId.generatePerson();
  const id = await verifyAttempt(verifier, unlinked);
  const response = await signIn(auth, id, browser);
  assert.equal(response.status, 401);
  assert.equal(response.headers.has("set-cookie"), false);
});
