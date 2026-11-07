/**
 * Rateless (fountain) coding of a message into fixed-size fragments, in the spirit of BC-UR multipart QR codes
 * (random linear fountain code, decoded by elimination rather than peeling: small messages, ~no overhead).
 *
 * Frames 0..k-1 carry the k fragments in order. Every later frame is the XOR of a pseudo-random set of fragments,
 * chosen from the frame index and the message checksum, so both sides derive the same set without sending it.
 * Any k frames or a couple more rebuild the message: a missed frame never costs a full loop.
 */

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** small deterministic PRNG (mulberry32), identical on both sides */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** the fragments mixed into frame `index` of a message cut into `count` fragments */
export function fragmentsOf(index: number, count: number, checksum: number): number[] {
  if (index < count) return [index];
  const random = prng(Math.imul(index, 0x9e3779b1) ^ checksum);
  // each fragment with a chance of 1/2: dense combinations, almost always independent from the frames already read
  const indexes = Array.from({ length: count }, (_, i) => i).filter(() => random() < 0.5);
  return indexes.length ? indexes : [Math.floor(random() * count)];
}

const xorInto = (target: Uint8Array, source: Uint8Array) => {
  for (let i = 0; i < target.length; i++) target[i] ^= source[i];
};

export class FountainEncoder {
  readonly fragments: Uint8Array[];
  readonly checksum: number;
  readonly length: number;
  readonly fragmentLength: number;

  constructor(message: Uint8Array, maxFragmentLength: number) {
    this.length = message.length;
    this.checksum = crc32(message);
    const count = Math.max(1, Math.ceil(message.length / maxFragmentLength));
    // same-sized fragments, as small as possible for this count (the last one is zero-padded)
    this.fragmentLength = Math.max(1, Math.ceil(message.length / count));
    this.fragments = Array.from({ length: count }, (_, i) => {
      const fragment = new Uint8Array(this.fragmentLength);
      fragment.set(message.subarray(i * this.fragmentLength, (i + 1) * this.fragmentLength));
      return fragment;
    });
  }

  get count() {
    return this.fragments.length;
  }

  frame(index: number): Uint8Array {
    const mixed = new Uint8Array(this.fragmentLength);
    for (const i of fragmentsOf(index, this.count, this.checksum)) xorInto(mixed, this.fragments[i]);
    return mixed;
  }
}

/**
 * Decoder by Gaussian elimination over GF(2): every frame independent from the ones already read brings one more
 * fragment, whatever frames were missed (a message of k fragments needs about k + 2 frames).
 * Rows are kept fully reduced, by pivot: once there are k of them, each one is a single fragment.
 */
export class FountainDecoder {
  readonly count: number;
  private rows = new Map<number, { mask: bigint; data: Uint8Array }>();
  private seen = new Set<number>();

  constructor(
    readonly length: number,
    readonly checksum: number,
    readonly fragmentLength: number,
  ) {
    this.count = Math.max(1, Math.ceil(length / fragmentLength));
  }

  /** whether a frame with these parameters belongs to the message being decoded */
  matches(length: number, checksum: number, fragmentLength: number) {
    return length === this.length && checksum === this.checksum && fragmentLength === this.fragmentLength;
  }

  /** fragments known so far (rank of the frames read) */
  get solvedCount() {
    return this.rows.size;
  }

  isComplete() {
    return this.rows.size === this.count;
  }

  /** returns true when the frame brought something new */
  receive(index: number, data: Uint8Array): boolean {
    if (data.length !== this.fragmentLength || this.isComplete() || this.seen.has(index)) return false;
    this.seen.add(index);
    let mask = fragmentsOf(index, this.count, this.checksum).reduce((m, i) => m | (1n << BigInt(i)), 0n);
    const row = Uint8Array.from(data);
    for (const [pivot, known] of this.rows) {
      if ((mask >> BigInt(pivot)) & 1n) {
        mask ^= known.mask;
        xorInto(row, known.data);
      }
    }
    if (mask === 0n) return false;
    let pivot = 0;
    while (!((mask >> BigInt(pivot)) & 1n)) pivot++;
    for (const known of this.rows.values()) {
      if ((known.mask >> BigInt(pivot)) & 1n) {
        known.mask ^= mask;
        xorInto(known.data, row);
      }
    }
    this.rows.set(pivot, { mask, data: row });
    return true;
  }

  /** the message, once complete and checked against its checksum */
  result(): Uint8Array | undefined {
    if (!this.isComplete()) return undefined;
    const message = new Uint8Array(this.count * this.fragmentLength);
    for (let i = 0; i < this.count; i++) message.set(this.rows.get(i)!.data, i * this.fragmentLength);
    const trimmed = message.subarray(0, this.length);
    return crc32(trimmed) === this.checksum ? trimmed : undefined;
  }
}
