import { VaultysId } from "@vaultys/id";
import { WalletAuthServer } from "@vaultys/wallet-auth/server";

export function directMode() {
  const mode = process.env.VAULTYS_AUTH_MODE ?? (process.env.VAULTYS_ISSUER ? "oidc" : "direct");
  return mode === "direct";
}

export function appOrigin() {
  return new URL(process.env.AUTH_URL ?? "http://localhost:3000").origin;
}

export const browserCookie = () => appOrigin().startsWith("https:") ? "__Host-vaultys_browser" : "vaultys_browser";

const state = globalThis as typeof globalThis & { vaultysNextExample?: WalletAuthServer };

export function walletServer() {
  if (!state.vaultysNextExample) {
    const secret = process.env.VAULTYS_APP_SECRET;
    if (!secret) throw new Error("Set VAULTYS_APP_SECRET to a VaultysID machine secret");
    state.vaultysNextExample = new WalletAuthServer({
      identity: VaultysId.fromSecret(secret, "base64"),
      origin: appOrigin(),
      name: "VaultysID Auth.js example",
      allowLocalhost: true,
    });
  }
  return state.vaultysNextExample;
}

export function browserSession(request: Request): string | null {
  const name = browserCookie() + "=";
  const value = request.headers.get("cookie")?.split(";").map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(name))?.slice(name.length);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

export const walletHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};

export function walletPreflight() {
  return new Response(null, { status: 204, headers: walletHeaders });
}
