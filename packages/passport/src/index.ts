import { Strategy } from "passport-strategy";
import type { Request } from "express";

interface VerifiedWallet {
  did: string;
  publicId: string;
}

export interface VaultysIDStrategyOptions<User extends object> {
  /** Read the attempt binding from trusted server-side request state. */
  getBrowserSession(request: Request): string | null | Promise<string | null>;
  /** Consume a verified attempt from the verifier that started it. */
  consume(attemptId: string, browserSession: string): VerifiedWallet | null | Promise<VerifiedWallet | null>;
  /** Look up the app's Passport user. Return null to deny access. */
  resolveUser(wallet: VerifiedWallet, request: Request): User | null | Promise<User | null>;
}

export class VaultysIDStrategy<User extends object> extends Strategy {
  readonly name = "vaultysid";

  constructor(private readonly options: VaultysIDStrategyOptions<User>) {
    super();
  }

  async authenticate(request: Request): Promise<void> {
    try {
      const attemptId: unknown = request.body?.attemptId;
      if (request.method !== "POST" || typeof attemptId !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(attemptId)) {
        return this.fail(400);
      }
      const browser = await this.options.getBrowserSession(request);
      const wallet = browser ? await this.options.consume(attemptId, browser) : null;
      const user = wallet ? await this.options.resolveUser(wallet, request) : null;
      if (!user) return this.fail(401);
      this.success(user);
    } catch (error) {
      this.error(error instanceof Error ? error : new Error("Wallet sign-in failed"));
    }
  }
}
