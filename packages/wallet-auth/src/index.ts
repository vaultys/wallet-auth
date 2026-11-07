import { Challenger, VaultysId, crypto } from "@vaultys/id";

const { Buffer } = crypto;
export const DEFAULT_WALLET_URL = "https://wallet.vaultys.net";
export const DEFAULT_PEERJS_HOST = "0.peerjs.com";

export interface VerifiedWallet {
  /** Canonical v1 DID, regardless of the exchange's wire version. */
  did: string;
  /** The verified public identity, encoded in base64 for later enrolled-wallet sign-in. */
  publicId: string;
}

export interface WalletAuthChannel {
  send(frame: Uint8Array, signal: AbortSignal): Promise<void>;
  receive(signal: AbortSignal): Promise<Uint8Array>;
  close(): Promise<void>;
}

export interface VerifyOptions {
  expectedDid?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function walletInvitation(link: string, walletUrl = DEFAULT_WALLET_URL): string {
  const url = new URL(walletUrl);
  if (url.protocol !== "https:") throw new Error("Wallet URL must use HTTPS");
  url.hash = encodeURIComponent(link);
  return url.href;
}

export function addAppIdentity(link: string, app: VaultysId, name?: string): string {
  const url = new URL(link);
  url.searchParams.set("protocol", "p2p");
  url.searchParams.set("service", "auth");
  url.searchParams.set("v", "1");
  url.searchParams.set("id", app.id.toString("base64"));
  if (name) url.searchParams.set("name", name.slice(0, 64));
  return url.href;
}

/** One responder-side exchange. Keep it private to the current attempt. */
export class WalletExchange {
  private readonly challenger: Challenger;
  private phase: "initial" | "proof" | "done" | "failed" = "initial";

  constructor(identity: VaultysId, timeoutMs: number, private readonly expectedDid?: string) {
    this.challenger = new Challenger(identity, timeoutMs);
  }

  async advance(frame: Uint8Array): Promise<
    { reply: Uint8Array; wallet?: never } | { reply?: never; wallet: VerifiedWallet }
  > {
    const phase = this.phase;
    if (phase !== "initial" && phase !== "proof") throw new Error("Wallet exchange is closed");
    this.phase = "failed";

    const certificate = Challenger.deserializeCertificate(frame);
    if (certificate.protocol !== "p2p" || certificate.service !== "auth") {
      throw new Error("Unexpected wallet protocol");
    }
    if (phase === "initial") {
      // The library can also sign a STEP1 frame when uninitialized. Only accept a fresh INIT here.
      if (certificate.state !== 0 || !certificate.pk1) throw new Error("Expected a wallet challenge");
      const candidate = VaultysId.fromId(certificate.pk1).toVersion(1);
      if (this.expectedDid && candidate.did !== this.expectedDid) throw new Error("Unexpected wallet");
      await this.challenger.update(frame);
      this.phase = "proof";
      return { reply: this.challenger.getCertificate() };
    }

    // Bind the final signature to the complete transcript the verifier just signed.
    if (!Buffer.from(Challenger.serializeCertificate(certificate)).equals(this.challenger.getUnsignedChallenge()!)) {
      throw new Error("Wallet proof does not match the attempt");
    }
    await this.challenger.update(frame);
    if (!this.challenger.isComplete()) throw new Error("Incomplete wallet proof");
    const contact = this.challenger.getContactId().toVersion(1);
    this.phase = "done";
    return { wallet: { did: contact.did, publicId: contact.id.toString("base64") } };
  }
}

/** Verify an already connected channel. The caller owns its lifetime and closes it. */
export async function verifyWallet(
  identity: VaultysId,
  channel: WalletAuthChannel,
  { expectedDid, signal, timeoutMs = 60_000 }: VerifyOptions = {},
): Promise<VerifiedWallet> {
  const deadline = AbortSignal.timeout(timeoutMs);
  const attemptSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const exchange = new WalletExchange(identity, timeoutMs, expectedDid);
  const first = await channel.receive(attemptSignal);
  attemptSignal.throwIfAborted();
  const { reply } = await exchange.advance(first);
  attemptSignal.throwIfAborted();
  await channel.send(reply!, attemptSignal);
  attemptSignal.throwIfAborted();
  const proof = await channel.receive(attemptSignal);
  attemptSignal.throwIfAborted();
  const { wallet } = await exchange.advance(proof);
  attemptSignal.throwIfAborted();
  return wallet!;
}
