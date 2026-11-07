import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { CryptoChannel, VaultysId, crypto } from "@vaultys/id";
import {
  addAppIdentity, DEFAULT_PEERJS_HOST, DEFAULT_WALLET_URL, WalletExchange, walletInvitation,
  type VerifiedWallet,
} from "./index.js";

const { Buffer } = crypto;
const hash = (input: string) => createHash("sha256").update(input).digest("hex");
const refusal = "AA==";

export type StartMode = "https" | "peerjs" | "code" | "peer-code";
type Status = "waiting" | "exchanging" | "verified" | "refused";

export interface StartOptions {
  /** A secret, server-controlled browser session ID. Keep it out of invitations. */
  browserSession: string;
  mode?: StartMode;
  /** Public identity from your enrolled-account store, required for code modes. */
  enrolledWalletId?: string;
}

export interface SignInAttempt {
  id: string;
  expiresAt: number;
  url?: string;
  code?: string;
  peer?: { host: string; peerId: string; endpoint: string };
}

interface Attempt {
  browser: string;
  expiresAt: number;
  key: string;
  registration: string;
  exchange: WalletExchange;
  proofIndex?: string;
  state: Status;
  busy: boolean;
  wallet?: VerifiedWallet;
}

export interface WalletAuthServerOptions {
  identity: VaultysId;
  origin: string;
  name?: string;
  peerHost?: string;
  walletUrl?: string;
  ttlMs?: number;
  maxAttempts?: number;
  /** Allows an HTTP callback at http://localhost for local development. */
  allowLocalhost?: boolean;
}

/** A single-process verifier. All frame, status and finish calls for an attempt must reach this instance. */
export class WalletAuthServer {
  private readonly identity: VaultysId;
  private readonly origin: string;
  private readonly peerHost: string;
  private readonly walletUrl: string;
  private readonly ttlMs: number;
  private readonly maxAttempts: number;
  private readonly attempts = new Map<string, Attempt>();
  private readonly registrations = new Map<string, Attempt>();
  private readonly proofs = new Map<string, Attempt>();

  constructor(private readonly options: WalletAuthServerOptions) {
    const url = new URL(options.origin);
    const local = options.allowLocalhost && url.protocol === "http:" && url.hostname === "localhost";
    if ((!local && url.protocol !== "https:") || url.origin !== options.origin) {
      throw new Error("Configure the app's canonical HTTPS origin");
    }
    this.identity = VaultysId.fromSecret(options.identity.getSecret()).toVersion(1);
    if (!this.identity.isMachine()) throw new Error("Wallet sign-in requires a machine identity");
    this.origin = url.origin;
    this.peerHost = options.peerHost ?? DEFAULT_PEERJS_HOST;
    if (!/^[a-z0-9.-]+$/i.test(this.peerHost)) throw new Error("Configure a PeerJS host name");
    this.walletUrl = options.walletUrl ?? DEFAULT_WALLET_URL;
    walletInvitation("vaultys://register", this.walletUrl);
    this.ttlMs = options.ttlMs ?? 120_000;
    this.maxAttempts = options.maxAttempts ?? 1_000;
    if (!Number.isSafeInteger(this.ttlMs) || this.ttlMs <= 0 ||
        !Number.isSafeInteger(this.maxAttempts) || this.maxAttempts <= 0) {
      throw new Error("Attempt lifetime and limit must be positive integers");
    }
  }

  async wellKnown() {
    return {
      serverId: this.identity.id.toString("base64"),
      signature: (await this.identity.signChallenge(new URL(this.origin).host)).toString("base64"),
      timestamp: Date.now(),
      userCode: true,
    };
  }

  private link(key: string) {
    const params = new URLSearchParams({ url: this.origin + "/api/auth/connect", key, v: "1" });
    return `vaultys://register?${params}`;
  }

  private remove(id: string, attempt: Attempt) {
    this.attempts.delete(id);
    this.registrations.delete(attempt.registration);
    if (attempt.proofIndex) this.proofs.delete(attempt.proofIndex);
    attempt.state = "refused";
  }

  async start({ browserSession, mode = "https", enrolledWalletId }: StartOptions): Promise<SignInAttempt> {
    if (!browserSession) throw new Error("A browser session is required");
    if (!["https", "peerjs", "code", "peer-code"].includes(mode)) throw new Error("Unknown sign-in mode");
    const byCode = mode === "code" || mode === "peer-code";
    const peer = mode === "peerjs" || mode === "peer-code";
    let secret: Uint8Array | null = null;
    let expectedDid: string | undefined;
    if (byCode) {
      if (!enrolledWalletId) throw new Error("An enrolled wallet is required for code sign-in");
      const wallet = VaultysId.fromId(enrolledWalletId, undefined, "base64").toVersion(1);
      expectedDid = wallet.did;
      secret = await this.identity.performDiffieHellman(wallet);
      if (!secret) throw new Error("This wallet cannot use short codes");
    }
    const now = Date.now();
    const browser = hash(browserSession);
    for (const [id, attempt] of this.attempts) {
      if (attempt.expiresAt <= now || attempt.browser === browser) this.remove(id, attempt);
    }
    if (this.attempts.size >= this.maxAttempts) throw new Error("Too many sign-in attempts");

    let key = randomBytes(32).toString("hex");
    let code: string | undefined;
    let proofIndex: string | undefined;
    let registration: string;
    do {
      if (secret) {
        code = (peer ? "1" : "0") + randomInt(10_000_000).toString().padStart(7, "0");
        const scope = peer ? `vaultys-code-peer|v1|${code}|${this.identity.did}` : `vaultys-code|v1|${code}|${this.origin}`;
        const proof = createHmac("sha256", secret).update(scope).digest("hex");
        if (peer) key = proof;
        else proofIndex = hash(`${expectedDid}|${proof}`);
      }
      registration = hash(`vaultys-${key}-server`);
    } while (this.registrations.has(registration) || (proofIndex && this.proofs.has(proofIndex)));
    const id = randomBytes(24).toString("base64url");
    const expiresAt = now + (byCode ? Math.min(60_000, this.ttlMs) : this.ttlMs);
    const attempt: Attempt = {
      browser, expiresAt, key, registration, proofIndex, state: "waiting", busy: false,
      exchange: new WalletExchange(this.identity, Math.min(this.ttlMs, 60_000), expectedDid),
    };
    this.attempts.set(id, attempt);
    this.registrations.set(registration, attempt);
    if (proofIndex) this.proofs.set(proofIndex, attempt);

    const result: SignInAttempt = { id, expiresAt, code };
    if (peer) {
      const host = byCode ? DEFAULT_PEERJS_HOST : this.peerHost;
      result.peer = { host, peerId: hash(`vaultys-initiator-${key}`), endpoint: `/api/auth/connect/${registration}` };
      if (!byCode) {
        const link = addAppIdentity(`vaultys://peerjs?${new URLSearchParams({ key, host })}`, this.identity, this.options.name);
        result.url = walletInvitation(link, this.walletUrl);
      }
    } else if (!byCode) {
      result.url = walletInvitation(this.link(key), this.walletUrl);
    }
    return result;
  }

  /** Return the WalletID code resolution response. Apply request rate limits at your HTTP boundary. */
  resolveCode(did: string, proof: string) {
    if (!/^did:vaultys:[0-9a-f]{40}$/.test(did) || !/^[0-9a-f]{64}$/.test(proof)) return null;
    const attempt = this.proofs.get(hash(`${did}|${proof}`));
    if (!attempt || attempt.expiresAt <= Date.now() || attempt.state !== "waiting") return null;
    return { url: this.link(attempt.key), context: { organization: this.options.name ?? new URL(this.origin).host, hostname: new URL(this.origin).hostname } };
  }

  /** Accept one sealed, base64 frame using WalletID's BrowserChannel wire format. */
  async walletFrame(registration: string, body: string): Promise<string> {
    const attempt = this.registrations.get(registration);
    if (!attempt || attempt.expiresAt <= Date.now() || attempt.busy ||
        (attempt.state !== "waiting" && attempt.state !== "exchanging")) return refusal;
    if (body.length > 256_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return refusal;
    const key = Buffer.from(attempt.key, "hex");
    let frame: Uint8Array;
    try {
      frame = CryptoChannel.decrypt(Buffer.from(body, "base64"), key);
    } catch {
      return refusal;
    }
    attempt.busy = true;
    try {
      const result = await attempt.exchange.advance(frame);
      if (this.registrations.get(registration) !== attempt || attempt.expiresAt <= Date.now()) return refusal;
      if (result.wallet) {
        attempt.wallet = result.wallet;
        attempt.state = "verified";
      } else {
        attempt.state = "exchanging";
      }
      return CryptoChannel.encrypt(Buffer.from(result.reply ?? new Uint8Array()), key).toString("base64");
    } catch {
      attempt.state = "refused";
      return refusal;
    } finally {
      attempt.busy = false;
    }
  }

  private owned(id: string, browserSession: string) {
    const attempt = this.attempts.get(id);
    if (!attempt || attempt.expiresAt <= Date.now()) return undefined;
    if (!timingSafeEqual(Buffer.from(attempt.browser, "hex"), Buffer.from(hash(browserSession), "hex"))) return undefined;
    return attempt;
  }

  status(id: string, browserSession: string): Status | "expired" {
    return this.owned(id, browserSession)?.state ?? "expired";
  }

  /** Synchronously consume the verified identity once. The app decides whether to issue a session. */
  consume(id: string, browserSession: string): VerifiedWallet | null {
    const attempt = this.owned(id, browserSession);
    if (!attempt?.wallet || attempt.state !== "verified") return null;
    const wallet = attempt.wallet;
    this.remove(id, attempt);
    return wallet;
  }

  cancel(id: string, browserSession: string) {
    const attempt = this.owned(id, browserSession);
    if (attempt) this.remove(id, attempt);
  }
}
