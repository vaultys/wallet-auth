"use client";

import { useState } from "react";
import { WalletSignIn } from "../wallet-sign-in";

type Action = { kind: "confirm" } | { kind: "link"; proof: string } | { kind: "revoke"; did: string };

export function WalletManagement({ wallets, current }: { wallets: string[]; current: string }) {
  const [action, setAction] = useState<Action | null>(null);

  return (
    <section aria-labelledby="wallets-heading">
      <h2 id="wallets-heading">Linked wallets</h2>
      <ul>
        {wallets.map((did) => (
          <li key={did}>
            <code>{did}</code>{" "}
            {did === current ? <span>(current wallet)</span> : (
              <button type="button" disabled={Boolean(action)} onClick={() => setAction({ kind: "revoke", did })}>Revoke wallet</button>
            )}
          </li>
        ))}
      </ul>
      {!action ? (
        <button type="button" onClick={() => setAction({ kind: "confirm" })}>Add a recovery wallet</button>
      ) : (
        <div>
          {action.kind === "confirm" && (
            <>
              <h3>Confirm with your current wallet</h3>
              <WalletSignIn key="confirm" operation={{ purpose: "confirm", onVerified: (proof) => setAction({ kind: "link", proof }) }} />
            </>
          )}
          {action.kind === "link" && (
            <>
              <h3>Approve with the new wallet</h3>
              <WalletSignIn key="link" operation={{ purpose: "link", target: action.proof }} />
            </>
          )}
          {action.kind === "revoke" && (
            <>
              <h3>Confirm revocation with your current wallet</h3>
              <p><code>{action.did}</code> will lose access to this account.</p>
              <WalletSignIn key={action.did} operation={{ purpose: "revoke", target: action.did }} />
            </>
          )}
          <button type="button" onClick={() => setAction(null)}>Close wallet setup</button>
        </div>
      )}
    </section>
  );
}
