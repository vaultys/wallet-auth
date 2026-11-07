import assert from "node:assert/strict";
import test from "node:test";
import { VaultysID } from "../dist/index.js";

const options = {
  issuer: "https://hub.example.com/api/oidc/demo",
  clientId: "demo",
  clientSecret: "fixture",
};

test("uses the exact VaultysHub issuer and enables the OIDC browser checks", () => {
  const provider = VaultysID(options);
  assert.equal(provider.type, "oidc");
  assert.equal(provider.issuer, options.issuer);
  assert.deepEqual(provider.checks, ["pkce", "state", "nonce"]);
  assert.equal(provider.authorization.params.scope, "openid");
  assert.equal(provider.client.token_endpoint_auth_method, "client_secret_basic");
});

test("rejects unsafe issuers and incomplete client credentials", () => {
  for (const issuer of ["", "http://hub.example.com", "https://user@hub.example.com", "https://hub.example.com?a=b", "https://hub.example.com/#x"]) {
    assert.throws(() => VaultysID({ ...options, issuer }), /HTTPS OpenID Connect issuer/);
  }
  assert.throws(() => VaultysID({ ...options, clientId: "" }), /client ID and client secret/);
  assert.throws(() => VaultysID({ ...options, clientSecret: "" }), /client ID and client secret/);
});
