import type { OIDCConfig } from "@auth/core/providers";
import type { Profile } from "@auth/core/types";

export interface VaultysIDOptions {
  issuer: string;
  clientId: string;
  clientSecret: string;
  tokenEndpointAuthMethod?: "client_secret_basic" | "client_secret_post";
}

/** Configure a VaultysHub OpenID Connect application in Auth.js. */
export function VaultysID({
  issuer,
  clientId,
  clientSecret,
  tokenEndpointAuthMethod = "client_secret_basic",
}: VaultysIDOptions): OIDCConfig<Profile> {
  const issuerUrl = URL.parse(issuer);
  if (
    !issuerUrl ||
    issuerUrl.protocol !== "https:" ||
    issuerUrl.username ||
    issuerUrl.password ||
    issuerUrl.search ||
    issuerUrl.hash
  ) {
    throw new Error("VaultysID issuer must be an HTTPS OpenID Connect issuer URL");
  }
  if (!clientId || !clientSecret) {
    throw new Error("VaultysID requires a client ID and client secret");
  }

  return {
    id: "vaultysid",
    name: "VaultysID",
    type: "oidc",
    issuer,
    clientId,
    clientSecret,
    client: { token_endpoint_auth_method: tokenEndpointAuthMethod },
    authorization: { params: { scope: "openid" } },
    checks: ["pkce", "state", "nonce"],
  };
}

export { VaultysIDDirect, type VaultysIDDirectOptions } from "./direct.js";
