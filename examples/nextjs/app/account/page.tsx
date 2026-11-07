import { redirect } from "next/navigation";
import { auth, signOut } from "../../auth";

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
      <form action={async () => {
        "use server";
        await signOut({ redirectTo: "/" });
      }}>
        <button type="submit">Sign out</button>
      </form>
    </main>
  );
}
