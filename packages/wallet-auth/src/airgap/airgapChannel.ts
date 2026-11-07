import { Channel, CryptoChannel, crypto } from "@vaultys/id";
import { FountainDecoder, FountainEncoder } from "./fountain.js";
import { Frame, Role, decodeFrame, encodeFrame } from "./frames.js";

const { Buffer } = crypto;
type Buffer = crypto.Buffer;

/** shows a text as a QR code; called on every frame (the same text may come again) */
export interface AirgapDisplay {
  show(text: string): void;
}

/** reads QR codes from a camera and gives their text, as often as it can; `start` resolves once it reads */
export interface AirgapCamera {
  start(onText: (text: string) => void): void | Promise<void>;
  stop(): void | Promise<void>;
}

export type AirgapStatus = "waiting" | "connected" | "closing" | "closed";

export type AirgapProgress = {
  status: AirgapStatus;
  role: "initiator" | "responder";
  /** the message being shown, until the other side has it */
  sending?: { seq: number; bytes: number; fragments: number; framesShown: number };
  /** the message being read */
  receiving?: { seq: number; bytes: number; fragments: number; solved: number };
  stats: {
    framesShown: number;
    /** frames of this session read from the other screen */
    framesRead: number;
    /** frames that brought something new */
    framesUseful: number;
    messagesSent: number;
    messagesReceived: number;
    bytesSent: number;
    bytesReceived: number;
    startedAt?: number;
    connectedAt?: number;
  };
};

export type AirgapOptions = {
  display: AirgapDisplay;
  camera: AirgapCamera;
  /** bytes of message per QR code: bigger codes carry more but are harder to read from afar */
  maxFragmentLength?: number;
  /** ms between two QR codes */
  frameInterval?: number;
  /** shown by the initiator until the other side answers: its connection string by default, or a link built from it */
  invitation?: string | ((connectionString: string) => string);
  onProgress?: (progress: AirgapProgress) => void;
  /** on close, how long to wait for the other side to acknowledge the last message (Infinity: until `finish()`) */
  ackTimeout?: number;
  /** on close, how long to keep showing our acknowledgements for the other side, unless it closes first (Infinity: until `finish()`) */
  linger?: number;
};

type Outgoing = { seq: number; encoder: FountainEncoder; frameIndex: number; delivered?: Promise<void>; resolve: () => void; reject: (error: Error) => void };

const sessionTag = (key: Buffer) => crypto.hash("sha256", key).readUInt32BE(0);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Air-gapped channel: two devices exchange messages through animated QR codes, each one showing its frames on
 * its screen and reading the other's with its camera (screen to camera, both ways).
 *
 * Messages are encrypted with the key of the connection string (shown in the first QR code), cut by a fountain
 * code and acknowledged: `send` resolves once the other side has the message, `close` waits for the last one.
 */
export class AirgapChannel implements Channel {
  readonly key: string;
  readonly role: Role;
  private readonly secret: Buffer;
  private readonly tag: number;
  private options: Required<Omit<AirgapOptions, "invitation" | "onProgress">> & Pick<AirgapOptions, "invitation" | "onProgress">;

  private outbox: Outgoing[] = [];
  private nextSeq = 0;
  private received = 0;
  private decoder?: FountainDecoder;
  private inbox: Buffer[] = [];
  private waiting: { resolve: (data: Buffer) => void; reject: (error: Error) => void }[] = [];

  private status: AirgapStatus = "waiting";
  private started = false;
  /** the other side is closing */
  private peerClosing = false;
  /** …with nothing left to show: no message will come anymore */
  private peerDone = false;
  private timer?: ReturnType<typeof setInterval>;
  private connectedCallbacks: (() => void)[] = [];
  private closePromise?: Promise<void>;
  private finishing = false;
  private stats: AirgapProgress["stats"] = { framesShown: 0, framesRead: 0, framesUseful: 0, messagesSent: 0, messagesReceived: 0, bytesSent: 0, bytesReceived: 0 };

  /** without a key: initiator, shows the connection string first. With the key read from it: responder */
  constructor(options: AirgapOptions, key?: string) {
    this.role = key ? Role.Responder : Role.Initiator;
    this.key = key ?? crypto.randomBytes(32).toString("hex");
    this.secret = Buffer.from(this.key, "hex");
    if (this.secret.length !== 32) throw new Error("Invalid airgap key");
    this.tag = sessionTag(this.secret);
    this.options = { maxFragmentLength: 180, frameInterval: 200, ackTimeout: 10000, linger: 1500, ...options };
  }

  /** reads `vaultys://airgap?key=…`, also inside a longer link (`https://…#vaultys://airgap?…`) */
  static fromConnectionString(string: string, options: AirgapOptions): AirgapChannel | null {
    const at = string.indexOf("vaultys://airgap");
    if (at < 0) return null;
    const key = new URL(string.slice(at).replace("vaultys://", "https://")).searchParams.get("key");
    if (!key || !/^[0-9a-f]{64}$/i.test(key)) return null;
    return new AirgapChannel(options, key.toLowerCase());
  }

  fromConnectionString(string: string, options?: AirgapOptions): AirgapChannel | null {
    return AirgapChannel.fromConnectionString(string, options ?? this.options);
  }

  getConnectionString() {
    return `vaultys://airgap?key=${this.key}`;
  }

  onConnected(callback: () => void) {
    if (this.status !== "waiting") callback();
    else this.connectedCallbacks.push(callback);
  }

  setProgressListener(onProgress?: (progress: AirgapProgress) => void) {
    this.options.onProgress = onProgress;
  }

  async start() {
    if (this.started) return;
    this.started = true;
    this.stats.startedAt = Date.now();
    // the camera first: once a code is shown the other side may answer at once, it must not be missed
    await this.options.camera.start((text) => this.read(text));
    if (this.status === "closed") return;
    this.timer = setInterval(() => this.tick(), this.options.frameInterval);
    this.tick();
  }

  send(data: Buffer): Promise<void> {
    const promise = new Promise<void>((resolve, reject) => {
      if (this.status === "closed" || this.status === "closing") return reject(new Error("Channel closed"));
      const encrypted = CryptoChannel.encrypt(Buffer.from(data), this.secret);
      this.outbox.push({ seq: this.nextSeq++, encoder: new FountainEncoder(encrypted, this.options.maxFragmentLength), frameIndex: 0, resolve, reject });
      this.stats.bytesSent += encrypted.length;
    });
    // what is not delivered is rejected: not an unhandled rejection for callers that don't wait (as the library's refusals)
    promise.catch(() => {});
    const outgoing = this.outbox[this.outbox.length - 1];
    if (outgoing) outgoing.delivered = promise;
    this.report();
    return promise;
  }

  /**
   * Resolves once the other side has every message sent so far (rejects if the channel closes before). For callers
   * that don't wait for `send`, as the library's handshakes for their last message: success is only certain after it.
   */
  flush(): Promise<void> {
    return this.outbox[this.outbox.length - 1]?.delivered ?? Promise.resolve();
  }

  async receive(): Promise<Buffer> {
    const encrypted = this.inbox.shift() ?? (await this.nextMessage());
    return CryptoChannel.decrypt(encrypted, this.secret);
  }

  private nextMessage() {
    if (this.status === "closed") return Promise.reject(new Error("Channel closed"));
    if (this.peerDone) return Promise.reject(new Error("Channel closed by the other device"));
    return new Promise<Buffer>((resolve, reject) => this.waiting.push({ resolve, reject }));
  }

  /** waits for the other side to have every message sent, keeps showing the last acknowledgement a moment, then stops */
  close(): Promise<void> {
    if (!this.closePromise) this.closePromise = this.shutdown();
    return this.closePromise;
  }

  /** the user is done (e.g. a Done button while closing): stops at once, what was not delivered is lost */
  finish() {
    this.finishing = true;
    return this.close();
  }

  /** stops at once: what was not delivered is lost */
  abort() {
    return this.finish();
  }

  /** waits for a condition, at most `ms` (Infinity: no limit), or until finish() */
  private async waitFor(condition: () => boolean, ms: number) {
    const until = Date.now() + ms;
    while (!this.finishing && !condition() && Date.now() < until) await delay(50);
  }

  private async shutdown() {
    if (this.started && this.status !== "closed") {
      this.status = "closing";
      this.tick();
      await this.waitFor(() => !this.outbox.length, this.options.ackTimeout);
      // the other side may still be waiting for the acknowledgement of its last message, or for news of us: until it closes too
      if (this.stats.connectedAt) await this.waitFor(() => this.peerClosing, this.options.linger);
      // and it closes once it has seen us close: a second more for that
      if (this.peerClosing) await this.waitFor(() => false, Math.min(this.options.linger, 1000));
    }
    this.status = "closed";
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    for (const outgoing of this.outbox.splice(0)) outgoing.reject(new Error("Channel closed before delivery"));
    for (const waiter of this.waiting.splice(0)) waiter.reject(new Error("Channel closed"));
    if (this.started) await this.options.camera.stop();
    this.report();
  }

  private tick() {
    if (this.status === "closed") return;
    if (this.status === "waiting" && this.role === Role.Initiator) {
      // nothing from the other side yet: it has to read the invitation first
      const { invitation } = this.options;
      this.options.display.show(typeof invitation === "function" ? invitation(this.getConnectionString()) : (invitation ?? this.getConnectionString()));
      return;
    }
    const current = this.outbox[0];
    const frame: Frame = { tag: this.tag, role: this.role, ack: this.received, closing: this.status === "closing" };
    if (current) {
      const { encoder } = current;
      frame.data = {
        seq: current.seq,
        length: encoder.length,
        checksum: encoder.checksum,
        fragmentLength: encoder.fragmentLength,
        index: current.frameIndex,
        fragment: encoder.frame(current.frameIndex),
      };
      current.frameIndex++;
    }
    this.options.display.show(encodeFrame(frame));
    this.stats.framesShown++;
    this.report();
  }

  private read(text: string) {
    if (this.status === "closed") return;
    const frame = decodeFrame(text);
    if (!frame || frame.tag !== this.tag || frame.role === this.role) return;
    this.stats.framesRead++;
    let useful = false;

    if (this.status === "waiting") {
      this.status = "connected";
      this.stats.connectedAt = Date.now();
      useful = true;
      for (const callback of this.connectedCallbacks.splice(0)) callback();
    }

    // acknowledged messages are not shown anymore
    while (this.outbox.length && this.outbox[0].seq < frame.ack) {
      this.outbox.shift()!.resolve();
      this.stats.messagesSent++;
      useful = true;
    }

    if (frame.data && frame.data.seq === (this.received & 0xffff)) {
      const d = frame.data;
      if (!this.decoder || !this.decoder.matches(d.length, d.checksum, d.fragmentLength)) this.decoder = new FountainDecoder(d.length, d.checksum, d.fragmentLength);
      useful = this.decoder.receive(d.index, d.fragment) || useful;
      if (this.decoder.isComplete()) {
        const message = this.decoder.result();
        this.decoder = undefined;
        // a wrong checksum: start again from the next frames
        if (message) this.deliver(Buffer.from(message));
      }
    }

    this.peerClosing = this.peerClosing || frame.closing;
    if (frame.closing && !frame.data && !this.peerDone) {
      this.peerDone = true;
      for (const waiter of this.waiting.splice(0)) waiter.reject(new Error("Channel closed by the other device"));
    }

    if (useful) this.stats.framesUseful++;
    this.report();
  }

  private deliver(message: Buffer) {
    this.received++;
    this.stats.messagesReceived++;
    this.stats.bytesReceived += message.length;
    const waiter = this.waiting.shift();
    if (waiter) waiter.resolve(message);
    else this.inbox.push(message);
  }

  progress(): AirgapProgress {
    const current = this.outbox[0];
    return {
      status: this.status,
      role: this.role === Role.Initiator ? "initiator" : "responder",
      sending: current && { seq: current.seq, bytes: current.encoder.length, fragments: current.encoder.count, framesShown: current.frameIndex },
      receiving: this.decoder && { seq: this.received, bytes: this.decoder.length, fragments: this.decoder.count, solved: this.decoder.solvedCount },
      stats: { ...this.stats },
    };
  }

  private report() {
    this.options.onProgress?.(this.progress());
  }
}
