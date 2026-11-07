import { Peer } from "peerjs";
import type { SignInAttempt } from "./server.js";

type PeerOptions = NonNullable<SignInAttempt["peer"]>;

/** Forward WalletID's sealed PeerJS frames without the app identity or channel key. */
export async function openPeerRelay(
  { host, peerId, endpoint }: PeerOptions,
  signal: AbortSignal,
  onError: (error: unknown) => void,
): Promise<() => void> {
  signal.throwIfAborted();
  const target = new URL(endpoint, location.origin);
  if (target.origin !== location.origin) throw new Error("Peer relay requires a same-origin endpoint");

  const peer = new Peer(peerId, { host, secure: true, debug: 0 });
  const controller = new AbortController();
  const relaySignal = AbortSignal.any([controller.signal, signal]);
  const close = () => {
    signal.removeEventListener("abort", close);
    controller.abort();
    peer.destroy();
  };
  signal.addEventListener("abort", close, { once: true });

  try {
    await new Promise<void>((resolve, reject) => {
      relaySignal.addEventListener("abort", () => reject(relaySignal.reason), { once: true });
      peer.once("open", () => resolve());
      peer.once("error", reject);
    });
  } catch (error) {
    close();
    throw error;
  }

  const fail = (error: unknown) => {
    if (relaySignal.aborted) return;
    close();
    onError(error);
  };
  peer.on("error", fail);

  let connected = false;
  peer.on("connection", (connection) => {
    if (connected) {
      connection.close();
      return;
    }
    connected = true;
    let busy = false;
    connection.on("error", fail);
    connection.on("close", () => fail(new Error("Wallet disconnected")));
    connection.on("data", async (frame) => {
      if (busy || typeof frame !== "string" || frame.length > 256_000) {
        fail(new Error("Invalid PeerJS frame"));
        return;
      }
      busy = true;
      try {
        const response = await fetch(target, {
          method: "POST",
          headers: { "content-type": "text/plain" },
          body: frame,
          signal: relaySignal,
        });
        if (!response.ok) throw new Error("PeerJS relay request failed");
        const reply = await response.text();
        connection.send(reply);
        if (reply === "AA==") fail(new Error("Wallet exchange refused"));
      } catch (error) {
        fail(error);
      } finally {
        busy = false;
      }
    });
  });
  return close;
}
