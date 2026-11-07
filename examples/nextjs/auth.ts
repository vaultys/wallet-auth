import { VaultysID, VaultysIDDirect } from "@vaultys/authjs";
import NextAuth from "next-auth";
import { randomUUID } from "node:crypto";
import { signInWallet, walletIsActive } from "./accounts";
import { appOrigin, browserSession, directMode, walletServer } from "./wallet";

export const { handlers, auth, signIn, signOut } = NextAuth(() => {
  const direct = directMode();
  const issuer = direct ? appOrigin() : process.env.VAULTYS_ISSUER ?? "";
  const provider = direct
    ? VaultysIDDirect({
        getBrowserSession: browserSession,
        consume: (id, session) => walletServer().consume(id, session),
        resolveUser: ({ did }) => signInWallet(did),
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
          if (direct && user?.walletDid) {
            token.walletDid = user.walletDid;
            token.walletLogin = randomUUID();
          }
        }
        if (direct && (
          typeof token.walletSubject !== "string" || typeof token.walletDid !== "string" ||
          typeof token.walletLogin !== "string" || !walletIsActive(token.walletSubject, token.walletDid)
        )) return null;
        return token;
      },
      session({ session, token }) {
        if (typeof token.walletIssuer !== "string" || typeof token.walletSubject !== "string") return session;
        const identity = { issuer: token.walletIssuer, subject: token.walletSubject };
        if (!direct) session.walletIdentity = identity;
        else if (
          typeof token.walletDid === "string" && typeof token.walletLogin === "string"
        ) {
          session.walletIdentity = { ...identity, walletDid: token.walletDid, loginId: token.walletLogin };
        }
        return session;
      },
    },
  };
});

declare module "next-auth" {
  interface User {
    walletDid?: string;
  }
  interface Session {
    walletIdentity?: { issuer: string; subject: string; walletDid?: string; loginId?: string };
  }
}
