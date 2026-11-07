import assert from "node:assert/strict";
import test from "node:test";
import { VaultysIDDirect } from "../dist/index.js";

test("direct sign-in consumes a verified attempt bound to the browser exactly once", async () => {
  const attemptId = "a".repeat(32);
  const request = (cookie) => new Request("https://app.example.com/api/auth/callback/vaultysid-direct", {
    headers: cookie ? { cookie } : {},
  });
  let used = false;
  let lookups = 0;
  const provider = VaultysIDDirect({
    getBrowserSession: (incoming) => incoming.headers.get("cookie"),
    consume(id, session) {
      if (id !== attemptId || session !== "initiating-browser" || used) return null;
      used = true;
      return { did: "did:vaultys:test", publicId: "wallet-public-id" };
    },
    resolveUser(wallet) {
      lookups++;
      assert.equal(wallet.did, "did:vaultys:test");
      return { id: "app-user" };
    },
  });
  const authorize = provider.options.authorize;
  assert.equal(await authorize({ attemptId: 42 }, request("initiating-browser")), null);
  assert.equal(await authorize({ attemptId, browserSession: "initiating-browser" }, request()), null);
  assert.equal(await authorize({ attemptId }, request("other-browser")), null);
  assert.deepEqual(await authorize({ attemptId }, request("initiating-browser")), { id: "app-user" });
  assert.equal(await authorize({ attemptId }, request("initiating-browser")), null);
  assert.equal(lookups, 1);
});
