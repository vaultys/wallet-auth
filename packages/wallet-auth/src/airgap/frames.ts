import { decodeBase45, encodeBase45 } from "./base45.js";

/**
 * One QR code of the animation. Both screens show frames all the time:
 * - a frame always acknowledges the messages received so far (`ack`): the other side stops showing them;
 * - while a message is unacknowledged, its frames carry one fountain-coded fragment of it;
 * - `tag` ties the frame to the session (other QR codes in view are ignored), `role` to its sender
 *   (a side never reads its own frames, e.g. reflected in a window).
 *
 * Text form: "V1" + base45 of the bytes, all in the QR alphanumeric set.
 *
 * Bytes: tag(4) flags(1) ack(2) [seq(2) length(4) checksum(4) fragmentLength(2) index(4) fragment(…)]
 */
export const FRAME_PREFIX = "V1";
const HEADER = 7;
const DATA_HEADER = 16;

export enum Role {
  Initiator = 0,
  Responder = 1,
}

const FLAG_RESPONDER = 1;
const FLAG_DATA = 2;
const FLAG_CLOSING = 4;

export type Frame = {
  tag: number;
  role: Role;
  /** number of the other side's messages received */
  ack: number;
  /** the sender is closing the channel */
  closing: boolean;
  data?: {
    seq: number;
    length: number;
    checksum: number;
    fragmentLength: number;
    index: number;
    fragment: Uint8Array;
  };
};

export function encodeFrame(frame: Frame): string {
  const bytes = new Uint8Array(HEADER + (frame.data ? DATA_HEADER + frame.data.fragment.length : 0));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, frame.tag);
  view.setUint8(4, (frame.role === Role.Responder ? FLAG_RESPONDER : 0) | (frame.data ? FLAG_DATA : 0) | (frame.closing ? FLAG_CLOSING : 0));
  view.setUint16(5, frame.ack & 0xffff);
  if (frame.data) {
    const d = frame.data;
    view.setUint16(7, d.seq & 0xffff);
    view.setUint32(9, d.length);
    view.setUint32(13, d.checksum);
    view.setUint16(17, d.fragmentLength);
    view.setUint32(19, d.index);
    bytes.set(d.fragment, HEADER + DATA_HEADER);
  }
  return FRAME_PREFIX + encodeBase45(bytes);
}

/** undefined for anything that is not a frame (another QR code, a misread) */
export function decodeFrame(text: string): Frame | undefined {
  if (!text.startsWith(FRAME_PREFIX)) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = decodeBase45(text.slice(FRAME_PREFIX.length));
  } catch {
    return undefined;
  }
  if (bytes.length < HEADER) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = view.getUint8(4);
  const frame: Frame = { tag: view.getUint32(0), role: flags & FLAG_RESPONDER ? Role.Responder : Role.Initiator, ack: view.getUint16(5), closing: !!(flags & FLAG_CLOSING) };
  if (flags & FLAG_DATA) {
    if (bytes.length < HEADER + DATA_HEADER + 1) return undefined;
    const fragmentLength = view.getUint16(17);
    if (bytes.length !== HEADER + DATA_HEADER + fragmentLength) return undefined;
    frame.data = {
      seq: view.getUint16(7),
      length: view.getUint32(9),
      checksum: view.getUint32(13),
      fragmentLength,
      index: view.getUint32(19),
      fragment: bytes.subarray(HEADER + DATA_HEADER),
    };
  }
  return frame;
}
