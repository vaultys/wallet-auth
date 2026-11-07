import QRCode from "qrcode";
import { VaultysId } from "@vaultys/id";
import { openPeerRelay } from "@vaultys/wallet-auth/peerjs";
import { verifyOffline } from "@vaultys/wallet-auth/airgap";
import type { SignInAttempt, StartMode } from "@vaultys/wallet-auth/server";

const status = document.querySelector<HTMLParagraphElement>("#status")!;
const identity = document.querySelector<HTMLParagraphElement>("#identity")!;
const logout = document.querySelector<HTMLButtonElement>("#logout")!;
const code = document.querySelector<HTMLParagraphElement>("#code")!;
const link = document.querySelector<HTMLAnchorElement>("#wallet-link")!;
const qr = document.querySelector<HTMLCanvasElement>("#qr")!;
const camera = document.querySelector<HTMLVideoElement>("#camera")!;
const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-mode]")];
let current: AbortController | undefined;
let enrolled = false;
let signedIn = false;

async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/demo/${path}`, body ? {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  } : { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data;
}

function updateButtons() {
  for (const button of buttons) {
    const requiresEnrollment = button.dataset.mode?.endsWith("code");
    button.disabled = Boolean(current || signedIn || (requiresEnrollment && !enrolled));
  }
}

function showIdentity(did: string | null, offline = false) {
  signedIn = Boolean(did);
  identity.textContent = did ? `${offline ? "Local offline access" : "Signed in"} · ${did}` : "";
  identity.hidden = logout.hidden = !did;
  logout.dataset.offline = String(offline);
  updateButtons();
}

function sleep(signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 700);
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function online(mode: StartMode, controller: AbortController) {
  const { signal } = controller;
  const attempt = await request<SignInAttempt>("start", { mode });
  let finished = false;
  let relayError: unknown;
  const timer = setTimeout(() => controller.abort(new Error("Sign-in expired")), Math.max(0, attempt.expiresAt - Date.now()));
  try {
    signal.throwIfAborted();
    if (attempt.peer) {
      status.textContent = "Connecting to PeerJS…";
      await openPeerRelay(attempt.peer, signal, (error) => { relayError = error; });
    }
    if (attempt.url) {
      await QRCode.toCanvas(qr, attempt.url, { width: 340, margin: 2, errorCorrectionLevel: "M" });
      qr.style.removeProperty("width");
      qr.style.removeProperty("height");
      qr.hidden = link.hidden = false;
      link.href = attempt.url;
    }
    if (attempt.code) {
      code.textContent = attempt.code.slice(0, 4) + " " + attempt.code.slice(4);
      code.hidden = false;
    }
    status.textContent = attempt.code
      ? "Open WalletID, choose this app, enter the code, and approve."
      : "Scan the QR code or open WalletID and approve.";

    while (!signal.aborted) {
      const result = await request<{ status: string }>("status", { id: attempt.id }, signal);
      if (result.status === "verified") {
        const { did } = await request<{ did: string }>("finish", { id: attempt.id }, signal);
        enrolled = true;
        finished = true;
        showIdentity(did);
        return;
      }
      if (result.status === "expired" || result.status === "refused") throw new Error(`Sign-in ${result.status}.`);
      if (relayError) throw relayError;
      await sleep(signal);
    }
    signal.throwIfAborted();
  } finally {
    clearTimeout(timer);
    if (!finished) void request("cancel", { id: attempt.id }).catch(() => {});
  }
}

async function offline(signal: AbortSignal) {
  const secretKey = "wallet-auth-demo:offline-machine";
  const walletKey = "wallet-auth-demo:offline-did";
  const secret = localStorage.getItem(secretKey);
  const machine = secret ? VaultysId.fromSecret(secret, "base64") : await VaultysId.generateMachine();
  if (!secret) localStorage.setItem(secretKey, machine.getSecret("base64"));

  status.textContent = "Scan with WalletID's in-app scanner, then point both cameras at the other screen.";
  qr.hidden = camera.hidden = false;
  const expectedDid = localStorage.getItem(walletKey) ?? undefined;
  const wallet = await verifyOffline(machine, {
    canvas: qr, video: camera, signal, expectedDid, name: "VaultysID SDK demo (offline)",
    onProgress: ({ status: phase, receiving }) => {
      if (phase === "connected" && receiving) {
        status.textContent = `Reading wallet response… ${Math.min(100, Math.round(100 * receiving.solved / receiving.fragments))}%`;
      }
    },
  });
  if (!expectedDid) localStorage.setItem(walletKey, wallet.did);
  showIdentity(wallet.did, true);
}

async function start(mode: StartMode | "airgap") {
  if (current || signedIn) return;
  const controller = new AbortController();
  current = controller;
  updateButtons();
  cancel.hidden = false;
  status.textContent = "Starting sign-in…";
  try {
    if (mode === "airgap") await offline(controller.signal);
    else await online(mode, controller);
    status.textContent = "";
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Sign-in failed";
  } finally {
    controller.abort();
    current = undefined;
    qr.hidden = camera.hidden = link.hidden = code.hidden = cancel.hidden = true;
    link.removeAttribute("href");
    code.textContent = "";
    qr.getContext("2d")?.clearRect(0, 0, qr.width, qr.height);
    updateButtons();
  }
}

for (const button of buttons) {
  button.onclick = () => { void start(button.dataset.mode as StartMode | "airgap"); };
}
cancel.onclick = () => current?.abort(new Error("Sign-in cancelled."));
logout.onclick = async () => {
  try {
    if (logout.dataset.offline !== "true") await request("logout", {});
    showIdentity(null);
  } catch {
    status.textContent = "Could not sign out.";
  }
};
request<{ did: string | null; enrolled: boolean }>("session").then((result) => {
  enrolled = result.enrolled;
  if (!current && !signedIn) showIdentity(result.did);
}, () => {});
