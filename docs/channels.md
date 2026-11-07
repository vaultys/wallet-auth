# Sign-in channels

This guide covers the standalone SDK. A channel carries the messages in one WalletID sign-in attempt. The verifier checks the signed exchange, and the app decides whether the verified identity can get a session. This division lets the app use HTTPS, PeerJS, animated QR, or a custom transport with the same verifier.

## PeerJS

Use the WalletID-compatible `@vaultys/channel-peerjs` adapter. The app opens a channel and shows a QR code or wallet link carrying the `vaultys://peerjs` invitation, a fresh channel key, the signaling host, and the app identity. The wallet joins that channel and completes the existing `p2p/auth` exchange. A first-time invitation identifies the app by its key. Its display name alone does not verify a website domain.

PeerJS uses WebRTC for the data connection and PeerServer for signaling. The standalone example uses a public signaling host by default. Set `PEERJS_HOST` to a self-hosted PeerServer hostname for QR and link flows. WalletID expects secure signaling on the default HTTPS port and PeerJS path. Keep the app page open if it owns the data channel. A web app should forward the sealed handshake messages to its backend and let that backend verify the wallet and create the session. [PeerJS data connections](https://peerjs.com/client/getting-started#data-connections) · [Self-hosted PeerServer](https://github.com/peers/peerjs-server)

For 8-digit PeerJS codes, the code begins with `1` and is usable only by an already-enrolled wallet that can derive the channel key. This mode currently uses the wallet's built-in signaling host. The example stops the relay on cancellation or timeout. The app verifies the wallet's proof before issuing a session.

## Custom adapters

Pass a connected channel to `verifyWallet(machine, channel, options)` from `@vaultys/wallet-auth`. The caller owns the connection and closes it after the attempt.

```ts
interface WalletAuthChannel {
  send(frame: Uint8Array, signal: AbortSignal): Promise<void>;
  receive(signal: AbortSignal): Promise<Uint8Array>;
  close(): Promise<void>;
}
```

1. Open a connection scoped to one attempt. Keep invitation and connection setup in the adapter. For example, a WebSocket adapter can open a socket to a relay and pair it with a single-use attempt ID.
2. Send and receive complete binary frames in order. Buffer frames that arrive before the verifier calls `receive`. Preserve frame boundaries and use the agreed wire format and encryption for the WalletID transport you are bridging.
3. Reject pending sends and reads when the connection drops or the abort signal fires. Make `close()` safe to call more than once and release the socket, camera, or other resources it owns.
4. Pass the connected adapter to the SDK verifier. The verifier still checks the signed challenge, the intended counterpart and protocol, and the attempt's expiry. The app creates a session only after verification and its own access checks.

Use a bridge to keep compatibility with the released wallet. For example, let WalletID connect through its supported PeerJS channel, then forward the sealed frames over your custom connection to the backend. A brand-new transport used directly by WalletID needs a matching wallet adapter and an invitation format the wallet recognizes.

Use the [in-memory example](../packages/wallet-auth/test/wallet-auth.test.mjs) to see a complete exchange through a custom adapter. Test your adapter's ordered delivery, frame boundaries, cancellation, and disconnect handling. Test the matching WalletID connection mode before deployment.

## Offline animated QR

Import `verifyOffline` from `@vaultys/wallet-auth/airgap` and pass a local machine identity, a canvas for the QR frames, and a video element for the camera. The app loads the scanner before going offline. On the phone, open the in-app WalletID scanner, which can read the raw air-gap invitation offline. No remote server is involved in verification. Use a known wallet DID as `expectedDid` when unlocking an existing local account.

The air-gap transport source is reused from [@vaultys/channel-airgap at aae94a8](https://github.com/vaultys/channel-airgap/tree/aae94a81db8f3b8a7eb19d934cab221d09fb8ffd). The compatible 3.0.0 source is vendored with its [MIT license](../packages/wallet-auth/src/airgap/LICENSE) until that version is available from npm.
