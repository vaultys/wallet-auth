import Credentials from "@auth/core/providers/credentials";
import type { User } from "@auth/core/types";

interface VerifiedWallet {
  did: string;
  publicId: string;
}

export interface VaultysIDDirectOptions {
  /** Resolve the browser binding from a server-controlled cookie or session. */
  getBrowserSession(request: Request): string | null | Promise<string | null>;
  /** Consume one verified attempt from the verifier that created it. */
  consume(attemptId: string, browserSession: string): VerifiedWallet | null | Promise<VerifiedWallet | null>;
  /** Return a stable application user ID, or null to refuse access. */
  resolveUser(wallet: VerifiedWallet): (User & { id: string }) | null | Promise<(User & { id: string }) | null>;
}

/** Use a verified, browser-bound wallet attempt to sign in through Auth.js. */
export function VaultysIDDirect({ getBrowserSession, consume, resolveUser }: VaultysIDDirectOptions) {
  return Credentials({
    id: "vaultysid-direct",
    name: "VaultysID",
    credentials: { attemptId: { label: "Wallet attempt", type: "hidden" } },
    async authorize({ attemptId }, request) {
      if (typeof attemptId !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(attemptId)) return null;
      const browserSession = await getBrowserSession(request);
      if (!browserSession) return null;
      const wallet = await consume(attemptId, browserSession);
      return wallet ? resolveUser(wallet) : null;
    },
  });
}
