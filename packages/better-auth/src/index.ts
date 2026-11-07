import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, formCsrfMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

interface VerifiedWallet {
  did: string;
  publicId: string;
}

export interface VaultysIDOptions {
  /** Resolve the attempt's browser binding from a server-controlled cookie or session. */
  getBrowserSession(request: Request): string | null | Promise<string | null>;
  /** Consume a verified attempt from the verifier that created it. */
  consume(attemptId: string, browserSession: string): VerifiedWallet | null | Promise<VerifiedWallet | null>;
  /** Return the ID of an existing Better Auth user the wallet is allowed to sign in as. */
  resolveUserId(wallet: VerifiedWallet): string | null | Promise<string | null>;
}

export function vaultysID({ getBrowserSession, consume, resolveUserId }: VaultysIDOptions) {
  return {
    id: "vaultysid",
    endpoints: {
      signInVaultysID: createAuthEndpoint("/sign-in/vaultysid", {
        method: "POST",
        requireRequest: true,
        use: [formCsrfMiddleware],
        body: z.object({ attemptId: z.string().regex(/^[A-Za-z0-9_-]{32}$/) }),
      }, async (ctx) => {
        const request = ctx.request;
        if (!request || request.headers.get("origin") !== new URL(ctx.context.baseURL).origin) {
          throw new APIError("FORBIDDEN");
        }

        const browserSession = await getBrowserSession(request);
        const wallet = browserSession ? await consume(ctx.body.attemptId, browserSession) : null;
        const userId = wallet ? await resolveUserId(wallet) : null;
        const user = userId ? await ctx.context.internalAdapter.findUserById(userId) : null;
        if (!user) throw new APIError("UNAUTHORIZED", { message: "Wallet sign-in could not be completed" });

        const session = await ctx.context.internalAdapter.createSession(user.id);
        if (!session) throw new APIError("UNAUTHORIZED", { message: "Wallet sign-in could not be completed" });
        await setSessionCookie(ctx, { session, user });
        ctx.setHeader("Cache-Control", "no-store");
        return ctx.json({ userId: user.id });
      }),
    },
  } satisfies BetterAuthPlugin;
}
