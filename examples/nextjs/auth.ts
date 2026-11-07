import { VaultysID } from "@vaultys/authjs";
import NextAuth from "next-auth";

export const { handlers, auth, signIn, signOut } = NextAuth(() => {
  const provider = VaultysID({
    issuer: process.env.VAULTYS_ISSUER ?? "",
    clientId: process.env.VAULTYS_CLIENT_ID ?? "",
    clientSecret: process.env.VAULTYS_CLIENT_SECRET ?? "",
  });

  return {
    providers: [provider],
    session: { strategy: "jwt" },
    callbacks: {
      jwt({ token, account }) {
        if (account?.provider === "vaultysid") {
          token.walletIssuer = provider.issuer;
          token.walletSubject = account.providerAccountId;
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
