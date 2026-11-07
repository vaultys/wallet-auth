"use client";

import { useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import QRCode from "qrcode";
import { openPeerRelay } from "@vaultys/wallet-auth/peerjs";
import type { SignInAttempt } from "@vaultys/wallet-auth/server";

const endpoint = "/api/wallet/attempt";

type WalletOperation =
  | { purpose: "confirm"; onVerified(id: string): void }
  | { purpose: "link" | "revoke"; target: string };

export function WalletSignIn({ operation }: { operation?: WalletOperation }) {
  const current = useRef<AbortController | null>(null);
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState("");
  const [invitation, setInvitation] = useState<{ url: string; qr: string } | null>(null);

  useEffect(() => () => current.current?.abort(), []);

  async function start(mode: "https" | "peerjs") {
    if (current.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    current.current = controller;
    setActive(true);
    setMessage("Starting wallet sign-in…");
    let statusUrl: string | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let completed = false;
    const query = new URLSearchParams();
    if (operation) {
      query.set("purpose", operation.purpose);
      if ("target" in operation) query.set("target", operation.target);
    }

    try {
      query.set("mode", mode);
      const response = await fetch(`${endpoint}?${query}`, { method: "POST" });
      if (!response.ok) throw new Error("Could not start wallet sign-in");
      const attempt = await response.json() as SignInAttempt;
      query.delete("mode");
      query.set("id", attempt.id);
      statusUrl = `${endpoint}?${query}`;
      timeout = setTimeout(() => controller.abort(new Error("Sign-in expired. Start a new attempt.")), Math.max(0, attempt.expiresAt - Date.now()));
      signal.throwIfAborted();

      let relayError: unknown;
      if (attempt.peer) {
        setMessage("Connecting to PeerJS…");
        await openPeerRelay(attempt.peer, signal, (error) => { relayError = error; });
      }
      if (!attempt.url) throw new Error("The wallet link is unavailable");
      const qr = await QRCode.toDataURL(attempt.url, { width: 288, margin: 2 });
      signal.throwIfAborted();
      setInvitation({ url: attempt.url, qr });
      setMessage("Scan the QR code or open VaultysID and approve.");

      for (;;) {
        signal.throwIfAborted();
        const check = await fetch(statusUrl, { signal });
        if (!check.ok) throw new Error("Could not check wallet sign-in");
        const { status } = await check.json();
        if (status === "verified") break;
        if (status === "expired" || status === "refused") throw new Error(`Sign-in ${status}.`);
        if (relayError) throw relayError;
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      signal.throwIfAborted();
      if (operation?.purpose === "confirm") {
        completed = true;
        operation.onVerified(attempt.id);
        return;
      }
      if (operation) {
        const update = await fetch(statusUrl, { method: "PATCH", signal });
        if (!update.ok) {
          const detail = await update.json().catch(() => null);
          throw new Error(detail?.error ?? "Could not update your wallets. Start the operation again.");
        }
        completed = true;
        window.location.reload();
        return;
      }
      const session = await signIn("vaultysid-direct", {
        attemptId: attempt.id, redirect: false, redirectTo: "/account",
      });
      if (!session?.ok || session.error || !session.url) throw new Error("Could not create your sign-in session");
      completed = true;
      window.location.assign(session.url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed");
    } finally {
      clearTimeout(timeout);
      controller.abort();
      current.current = null;
      if (statusUrl && !completed) void fetch(statusUrl, { method: "DELETE" }).catch(() => {});
      setActive(false);
      setInvitation(null);
    }
  }

  return (
    <section aria-label="Wallet sign-in">
      <button type="button" disabled={active} onClick={() => { void start("https"); }}>QR or mobile link</button>
      <button type="button" disabled={active} onClick={() => { void start("peerjs"); }}>PeerJS QR</button>
      <p role="status">{message}</p>
      {invitation && (
        <div>
          {/* The QR is generated locally in the browser. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={invitation.qr} width={288} height={288} alt="VaultysID sign-in QR code" />
          <p><a href={invitation.url}>Open VaultysID</a></p>
        </div>
      )}
      {active && <button type="button" onClick={() => current.current?.abort(new Error("Sign-in cancelled."))}>Cancel</button>}
    </section>
  );
}
