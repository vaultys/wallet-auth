import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { Challenger, CryptoChannel, VaultysId, crypto } from "@vaultys/id";
import { createDemo } from "../app.mjs";

test("Passport creates a session after QR and returning-user code verification", async () => {
  const server = createServer().listen(0, "localhost");
  await once(server, "listening");
  const origin = `http://localhost:${server.address().port}`;
  const machine = (await VaultysId.generateMachine()).toVersion(1);
  const wallet = (await VaultysId.generatePerson()).toVersion(1);
  server.on("request", createDemo({ origin, identity: machine, sessionSecret: randomBytes(32).toString("hex") }));

  function browser() {
    let cookie;
    return async (path, body, requestOrigin = origin) => {
      const headers = { origin: requestOrigin, ...(cookie && { cookie }) };
      if (body) headers["content-type"] = "application/json";
      const result = await fetch(origin + "/api/demo/" + path, {
        method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body),
      });
      const nextCookie = result.headers.getSetCookie()[0];
      if (nextCookie) cookie = nextCookie.split(";")[0];
      return { result, data: await result.json(), cookie };
    };
  }

  async function approve(key) {
    const token = createHash("sha256").update(`vaultys-${key}-server`).digest("hex");
    const secret = crypto.Buffer.from(key, "hex");
    const challenge = new Challenger(wallet);
    challenge.createChallenge("p2p", "auth", 1, {});
    async function send() {
      const frame = CryptoChannel.encrypt(challenge.getCertificate(), secret).toString("base64");
      const result = await fetch(origin + "/api/auth/connect/" + token, {
        method: "POST", headers: { "content-type": "text/plain" }, body: frame,
      });
      assert.equal(result.status, 200);
      return CryptoChannel.decrypt(crypto.Buffer.from(await result.text(), "base64"), secret);
    }
    await challenge.update(await send());
    assert.equal(challenge.getContactId().toVersion(1).did, machine.did);
    await send();
  }

  const first = browser();
  const other = browser();
  try {
    const metadata = await (await fetch(origin + "/.well-known/vaultys.json")).json();
    assert.equal(metadata.serverId, machine.id.toString("base64"));
    assert.equal((await first("start", { mode: "https" }, "https://elsewhere.test")).result.status, 403);

    const { data: attempt, cookie: before } = await first("start", { mode: "https" });
    assert.equal((await first("finish", { id: attempt.id })).result.status, 401);
    await other("start", { mode: "https" });
    const invitation = new URL(decodeURIComponent(new URL(attempt.url).hash.slice(1)));
    await approve(invitation.searchParams.get("key"));
    assert.equal((await other("finish", { id: attempt.id })).result.status, 401);
    const signedIn = await first("finish", { id: attempt.id });
    assert.equal(signedIn.result.status, 200);
    assert.notEqual(signedIn.cookie, before);
    assert.equal(signedIn.data.did, wallet.did);
    assert.equal((await first("finish", { id: attempt.id })).result.status, 401);
    assert.deepEqual((await first("session")).data, { did: wallet.did, enrolled: true });
    assert.deepEqual((await other("session")).data, { did: null, enrolled: false });

    await first("logout", {});
    assert.deepEqual((await first("session")).data, { did: null, enrolled: true });
    const { data: codeAttempt } = await first("start", { mode: "code" });
    assert.match(codeAttempt.code, /^0\d{7}$/);
    const shared = await wallet.performDiffieHellman(VaultysId.fromId(machine.id));
    await approve(createHmac("sha256", shared).update(`vaultys-code-http|v1|${codeAttempt.code}|${origin}`).digest("hex"));
    assert.equal((await first("finish", { id: codeAttempt.id })).data.did, wallet.did);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
