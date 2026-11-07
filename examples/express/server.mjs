import { randomBytes } from "node:crypto";
import { VaultysId } from "@vaultys/id";
import { createDemo } from "./app.mjs";

const port = Number(process.env.PORT ?? "8082");
const origin = process.env.APP_ORIGIN ?? `http://localhost:${port}`;
const secret = process.env.VAULTYS_APP_SECRET;
const identity = secret ? VaultysId.fromSecret(secret, "base64") : await VaultysId.generateMachine();
const app = createDemo({
  origin,
  identity,
  peerHost: process.env.PEERJS_HOST,
  sessionSecret: process.env.EXPRESS_SESSION_SECRET ?? randomBytes(32).toString("hex"),
});
app.listen(port, "localhost", () => process.stdout.write(`WalletID Passport demo at ${origin}\n`));
