import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { Challenger, CryptoChannel, VaultysId, crypto } from "@vaultys/id";
import { verifyWallet } from "../dist/index.js";
import { AirgapChannel } from "../dist/airgap/airgapChannel.js";
import { WalletAuthServer } from "../dist/server.js";

const { Buffer } = crypto;
const origin = "https://app.example.com";
const machine = (await VaultysId.generateMachine()).toVersion(1);
const person = (await VaultysId.generatePerson()).toVersion(1);
const browser = "secret-browser-session";
const sha256 = (input) => createHash("sha256").update(input).digest("hex");
const server = (options) => new WalletAuthServer({ identity: machine, origin, ...options });
const deepLink = (url) => new URL(decodeURIComponent(new URL(url).hash.slice(1)));

function walletChallenge(identity = person, version = 1, service = "auth") {
  const wallet = new Challenger(identity);
  wallet.createChallenge("p2p", service, version, {});
  return wallet;
}

function wire(verifier, key) {
  const secret = Buffer.from(key, "hex");
  const registration = sha256(`vaultys-${key}-server`);
  return async (wallet) => {
    const frame = CryptoChannel.encrypt(wallet.getCertificate(), secret).toString("base64");
    const response = await verifier.walletFrame(registration, frame);
    if (response === "AA==") return null;
    return CryptoChannel.decrypt(Buffer.from(response, "base64"), secret);
  };
}

async function handshake(send, wallet = walletChallenge()) {
  const reply = await send(wallet);
  assert.ok(reply);
  await wallet.update(reply);
  assert.equal(wallet.getContactId().toVersion(1).did, machine.did);
  assert.deepEqual(await send(wallet), Buffer.alloc(0));
  return wallet;
}

test("HTTPS link binds the verified result to the browser and consumes it once", async () => {
  const verifier = server();
  const metadata = await verifier.wellKnown();
  assert.deepEqual(Object.keys(metadata).sort(), ["serverId", "signature", "timestamp"]);
  const published = VaultysId.fromId(metadata.serverId, undefined, "base64");
  assert.equal(published.did, machine.did);
  assert.ok(published.verifyChallenge("app.example.com", Buffer.from(metadata.signature, "base64"), true));

  for (const version of [0, 1]) {
    const attempt = await verifier.start({ browserSession: browser });
    const link = deepLink(attempt.url);
    assert.equal(link.searchParams.get("url"), origin + "/api/auth/connect");
    assert.equal(verifier.status(attempt.id, browser), "waiting");
    const send = wire(verifier, link.searchParams.get("key"));
    const wallet = await handshake(send, walletChallenge(person, version));
    assert.equal(await send(wallet), null);
    assert.equal(verifier.status(attempt.id, "another-browser"), "expired");
    assert.equal(verifier.consume(attempt.id, "another-browser"), null);
    assert.deepEqual(verifier.consume(attempt.id, browser), { did: person.did, publicId: person.id.toString("base64") });
    assert.equal(verifier.consume(attempt.id, browser), null);
  }
});

test("rejects the wrong service, a replay from another attempt, and cancelled attempts", async () => {
  const verifier = server();
  const start = async () => {
    const attempt = await verifier.start({ browserSession: browser });
    return { ...attempt, send: wire(verifier, deepLink(attempt.url).searchParams.get("key")) };
  };
  let attempt = await start();
  assert.equal(await attempt.send(walletChallenge(person, 1, "prf")), null);

  attempt = await start();
  const previous = await handshake(attempt.send);
  const next = await start();
  assert.ok(await next.send(walletChallenge()));
  assert.equal(await next.send(previous), null);
  assert.equal(verifier.consume(next.id, browser), null);

  attempt = await start();
  verifier.cancel(attempt.id, browser);
  assert.equal(await attempt.send(walletChallenge()), null);
});

test("returning-user codes directly derive the channel and are bound to an enrolled wallet", async () => {
  const verifier = server({ peerHost: "peer.example.com" });
  const publicId = person.id.toString("base64");
  const other = (await VaultysId.generatePerson()).toVersion(1);
  const shared = await person.performDiffieHellman(VaultysId.fromId(machine.id));
  const proof = (scope) => createHmac("sha256", shared).update(scope).digest("hex");

  const http = await verifier.start({ mode: "code", browserSession: browser, enrolledWalletId: publicId });
  assert.match(http.code, /^0\d{7}$/);
  const httpKey = proof(`vaultys-code-http|v1|${http.code}|${origin}`);
  const otherSecret = await other.performDiffieHellman(VaultysId.fromId(machine.id));
  const otherKey = createHmac("sha256", otherSecret).update(`vaultys-code-http|v1|${http.code}|${origin}`).digest("hex");
  assert.equal(await wire(verifier, otherKey)(walletChallenge(other)), null);
  assert.equal(await wire(verifier, httpKey)(walletChallenge(other)), null);
  assert.equal(verifier.consume(http.id, browser), null);

  const retry = await verifier.start({ mode: "code", browserSession: browser, enrolledWalletId: publicId });
  const retryKey = proof(`vaultys-code-http|v1|${retry.code}|${origin}`);
  assert.equal(retry.url, undefined);
  await handshake(wire(verifier, retryKey));
  assert.equal(verifier.consume(retry.id, browser).did, person.did);

  const peer = await verifier.start({ mode: "peer-code", browserSession: browser, enrolledWalletId: publicId });
  assert.match(peer.code, /^1\d{7}$/);
  const peerKey = proof(`vaultys-code-peer|v1|${peer.code}|${machine.did}`);
  assert.equal(peer.peer.host, "0.peerjs.com");
  assert.equal(peer.peer.peerId, sha256(`vaultys-initiator-${peerKey}`));
  assert.equal(peer.url, undefined);
  await handshake(wire(verifier, peerKey));
  assert.equal(verifier.consume(peer.id, browser).did, person.did);

  const qr = await verifier.start({ mode: "peerjs", browserSession: browser });
  const invitation = deepLink(qr.url);
  assert.equal(qr.peer.host, "peer.example.com");
  assert.equal(invitation.searchParams.get("id"), machine.id.toString("base64"));
  assert.equal(qr.peer.peerId, sha256(`vaultys-initiator-${invitation.searchParams.get("key")}`));
});

test("a custom in-memory adapter can complete the same exchange", async () => {
  const wallet = walletChallenge();
  const channel = {
    async receive(signal) {
      signal.throwIfAborted();
      return wallet.getCertificate();
    },
    async send(reply, signal) {
      signal.throwIfAborted();
      await wallet.update(reply);
    },
    async close() {},
  };
  try {
    assert.equal((await verifyWallet(machine, channel, { expectedDid: person.did })).did, person.did);
  } finally {
    await channel.close();
  }
});

test("animated QR frames carry a verified sign-in without network access", { timeout: 8000 }, async () => {
  const screens = ["", ""];
  const optics = (index) => {
    let timer;
    return {
      display: { show: (frame) => { screens[index] = frame; } },
      camera: {
        start: (read) => { timer = setInterval(() => read(screens[1 - index]), 3); },
        stop: () => clearInterval(timer),
      },
      frameInterval: 8, linger: 50, ackTimeout: 2000,
    };
  };
  const app = new AirgapChannel(optics(0));
  const phone = AirgapChannel.fromConnectionString(app.getConnectionString(), optics(1));
  const wallet = walletChallenge();
  try {
    await Promise.all([app.start(), phone.start()]);
    const signal = AbortSignal.timeout(5000);
    signal.addEventListener("abort", () => {
      void app.abort();
      void phone.abort();
    }, { once: true });
    const [result] = await Promise.all([
      verifyWallet(machine, {
        send: (bytes) => app.send(Buffer.from(bytes)),
        receive: () => app.receive(),
        close: () => app.close(),
      }, { signal, expectedDid: person.did }),
      (async () => {
        await phone.send(wallet.getCertificate());
        await wallet.update(await phone.receive());
        await phone.send(wallet.getCertificate());
      })(),
    ]);
    assert.equal(result.did, person.did);
    await Promise.all([app.close(), phone.close()]);
  } finally {
    await Promise.all([app.abort(), phone.abort()]);
  }
});
