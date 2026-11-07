import { signIn } from "../auth";
import { directMode } from "../wallet";
import { WalletSignIn } from "./wallet-sign-in";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <main>
      <h1>Sign in with VaultysID</h1>
      <p>Approve the sign-in from your wallet to open your account.</p>
      {directMode() ? <WalletSignIn /> : <form action={async () => {
        "use server";
        await signIn("vaultysid", { redirectTo: "/account" });
      }}>
        <button type="submit">Sign in with VaultysID</button>
      </form>}
    </main>
  );
}
