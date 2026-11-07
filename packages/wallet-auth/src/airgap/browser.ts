import QRCode from "qrcode";
import QrScanner from "qr-scanner";
import type { AirgapCamera, AirgapDisplay } from "./airgapChannel.js";

const ALPHANUMERIC = /^[0-9A-Z $%*+\-./:]*$/;

export type QrCodeDisplayOptions = {
  /** canvas size in pixels (shown at any CSS size) */
  size?: number;
  /** L carries the most, screens are clean enough for it */
  errorCorrectionLevel?: "L" | "M" | "Q" | "H";
  /** quiet zone, in modules */
  margin?: number;
};

/** draws frames as QR codes on a canvas, in the alphanumeric mode they are made for */
export class QrCodeDisplay implements AirgapDisplay {
  private last = "";
  constructor(
    private canvas: HTMLCanvasElement,
    private options: QrCodeDisplayOptions = {},
  ) {}

  show(text: string) {
    if (text === this.last) return;
    this.last = text;
    const { size = 640, errorCorrectionLevel = "L", margin = 2 } = this.options;
    // frames are alphanumeric (denser codes), the invitation is a link
    const content = ALPHANUMERIC.test(text) ? [{ data: text, mode: "alphanumeric" as const }] : text;
    QRCode.toCanvas(this.canvas, content, { errorCorrectionLevel, margin, width: size, color: { dark: "#000000", light: "#ffffff" } }, (error) => {
      if (error) console.error("airgap: QR code not drawn", error);
      // qrcode sets the canvas CSS size to its pixel size: the page's layout decides how big it is shown
      this.canvas.style.removeProperty("width");
      this.canvas.style.removeProperty("height");
    });
  }

  setOptions(options: QrCodeDisplayOptions) {
    this.options = { ...this.options, ...options };
    const last = this.last;
    this.last = "";
    if (last) this.show(last);
  }
}

export type QrScannerCameraOptions = {
  /** "user" (front: the screen faces the other device too), "environment" or a camera id */
  preferredCamera?: string;
  maxScansPerSecond?: number;
  /** the whole picture is scanned (the other screen may be anywhere), downscaled to this width at most */
  maxScanWidth?: number;
  onError?: (error: unknown) => void;
  /** restarts the camera when its picture stops (true by default) */
  keepAlive?: boolean;
};

/** reads QR codes from a camera with qr-scanner (the browser's BarcodeDetector when it has one, a worker otherwise) */
export class QrScannerCamera implements AirgapCamera {
  private scanner?: QrScanner;
  private watchdog?: ReturnType<typeof setInterval>;
  private restarting = false;
  constructor(
    private video: HTMLVideoElement,
    private options: QrScannerCameraOptions = {},
  ) {}

  async start(onText: (text: string) => void) {
    const { preferredCamera = "user", maxScansPerSecond = 25, maxScanWidth = 960, onError } = this.options;
    // started again after a failure: the previous scanner is released first
    this.stop();
    this.scanner = new QrScanner(this.video, (result) => onText(result.data), {
      returnDetailedScanResult: true,
      preferredCamera,
      maxScansPerSecond,
      highlightScanRegion: false,
      highlightCodeOutline: false,
      onDecodeError: () => {},
      calculateScanRegion: (video) => {
        const scale = Math.min(1, maxScanWidth / Math.max(1, video.videoWidth));
        return { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight, downScaledWidth: Math.round(video.videoWidth * scale), downScaledHeight: Math.round(video.videoHeight * scale) };
      },
    });
    try {
      await this.scanner.start();
    } catch (error) {
      onError?.(error);
      throw error;
    }
    if (this.options.keepAlive !== false) this.keepAlive(onText);
  }

  /** a camera may stall (just released by another scanner, the page hidden a moment…): played again, or restarted */
  private keepAlive(onText: (text: string) => void) {
    this.watchdog = setInterval(() => {
      const video = this.video;
      if (this.restarting || (video.readyState >= 2 && video.videoWidth > 0 && !video.paused)) return;
      this.restarting = true;
      const restart = () => this.start(onText).catch(() => {});
      (video.srcObject && video.paused ? video.play().catch(restart) : restart()).finally(() => (this.restarting = false));
    }, 2500);
  }

  async setCamera(camera: string) {
    this.options.preferredCamera = camera;
    await this.scanner?.setCamera(camera);
  }

  stop() {
    clearInterval(this.watchdog);
    this.watchdog = undefined;
    this.scanner?.stop();
    this.scanner?.destroy();
    this.scanner = undefined;
  }

  static listCameras() {
    return QrScanner.listCameras(true);
  }
}
