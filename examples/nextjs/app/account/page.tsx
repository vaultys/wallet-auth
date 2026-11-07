import { redirect } from "next/navigation";
import { auth, signOut } from "../../auth";
import { activeWallets } from "../../accounts";
import { WalletManagement } from "./wallet-management";

export default async function Account() {
  const session = await auth();
  if (!session?.walletIdentity) redirect("/");

  return (
    <main>
      <h1>Your account</h1>
      <p>You signed in with VaultysID.</p>
      <dl>
        <dt>Issuer</dt>
        <dd>{session.walletIdentity.issuer}</dd>
        <dt>Subject</dt>
        <dd>{session.walletIdentity.subject}</dd>
      </dl>
      {session.walletIdentity.walletDid && (
        <WalletManagement wallets={activeWallets(session.walletIdentity.subject)} current={session.walletIdentity.walletDid} />
      )}
      <form action={async () => {
        "use server";
        await signOut({ redirectTo: "/" });
      }}>
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
