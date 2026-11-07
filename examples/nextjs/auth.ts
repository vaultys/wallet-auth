import { VaultysID, VaultysIDDirect } from "@vaultys/authjs";
import NextAuth from "next-auth";
import { appOrigin, browserSession, directMode, walletServer } from "./wallet";

export const { handlers, auth, signIn, signOut } = NextAuth(() => {
  const direct = directMode();
  const issuer = direct ? appOrigin() : process.env.VAULTYS_ISSUER ?? "";
  const provider = direct
    ? VaultysIDDirect({
        getBrowserSession: browserSession,
        consume: (id, session) => walletServer().consume(id, session),
        // A real app looks up or creates a local account here and can refuse access.
        resolveUser: ({ did }) => ({ id: did }),
      })
    : VaultysID({
        issuer,
        clientId: process.env.VAULTYS_CLIENT_ID ?? "",
        clientSecret: process.env.VAULTYS_CLIENT_SECRET ?? "",
      });

  return {
    providers: [provider],
    session: { strategy: "jwt" },
    callbacks: {
      jwt({ token, account, user }) {
        const subject = account?.provider === "vaultysid-direct" ? user?.id : account?.providerAccountId;
        if (subject) {
          token.walletIssuer = issuer;
          token.walletSubject = subject;
        }
        return token;
      },
      session({ session, token }) {
        if (typeof token.walletIssuer === "string" && typeof token.walletSubject === "string") {
          session.walletIdentity = {
            issuer: token.walletIssuer,
            subject: token.walletSubject,
          };
        }
        return session;
      },
    },
  };
});

declare module "next-auth" {
  interface Session {
    walletIdentity?: { issuer: string; subject: string };
  }
}
