import { VaultysId, crypto } from "@vaultys/id";
import { AirgapChannel, type AirgapProgress } from "./airgap/airgapChannel.js";
import { QrCodeDisplay, QrScannerCamera } from "./airgap/browser.js";
import { addAppIdentity, verifyWallet, type VerifyOptions } from "./index.js";

export { AirgapChannel, QrCodeDisplay, QrScannerCamera };

interface OfflineOptions extends VerifyOptions {
  canvas: HTMLCanvasElement;
  video: HTMLVideoElement;
  name?: string;
  onProgress?: (progress: AirgapProgress) => void;
}

/** Complete the exchange on this device using only its camera and screen. */
export async function verifyOffline(identity: VaultysId, options: OfflineOptions) {
  const { canvas, video, name, onProgress, expectedDid, signal, timeoutMs = 300_000 } = options;
  const deadline = AbortSignal.timeout(timeoutMs);
  const attemptSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  attemptSignal.throwIfAborted();
  const app = VaultysId.fromSecret(identity.getSecret()).toVersion(1);
  if (!app.isMachine()) throw new Error("Offline sign-in requires a machine identity");

  const channel = new AirgapChannel({
    display: new QrCodeDisplay(canvas),
    camera: new QrScannerCamera(video),
    // The WalletID scanner can open the raw invitation while the phone is offline.
    invitation: (link) => addAppIdentity(link, app, name),
    onProgress,
  });
  const abort = () => { void channel.abort(); };
  attemptSignal.addEventListener("abort", abort, { once: true });
  try {
    await channel.start();
    const wallet = await verifyWallet(app, {
      send: (frame) => channel.send(crypto.Buffer.from(frame)),
      receive: () => channel.receive(),
      close: () => channel.close(),
    }, { signal: attemptSignal, expectedDid, timeoutMs });
    await channel.close();
    attemptSignal.throwIfAborted();
    return wallet;
  } finally {
    attemptSignal.removeEventListener("abort", abort);
    await channel.abort();
  }
}
