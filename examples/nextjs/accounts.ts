import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const state = globalThis as typeof globalThis & { vaultysDemoAccounts?: DatabaseSync };

function accounts() {
  if (!state.vaultysDemoAccounts) {
    const database = new DatabaseSync(process.env.VAULTYS_ACCOUNT_DB ?? ".vaultys-accounts.sqlite");
    database.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS wallets (
        did TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE INDEX IF NOT EXISTS wallet_account ON wallets (account_id);
    `);
    state.vaultysDemoAccounts = database;
  }
  return state.vaultysDemoAccounts;
}

/** The first verified wallet creates a demo account. Additional wallets resolve to that account. */
export function signInWallet(did: string) {
  const db = accounts();
  db.prepare("INSERT INTO wallets (did, account_id) VALUES (?, ?) ON CONFLICT (did) DO NOTHING").run(did, randomUUID());
  const row = db.prepare("SELECT account_id FROM wallets WHERE did = ? AND revoked = 0").get(did);
  return row ? { id: String(row.account_id), walletDid: did } : null;
}

export function walletIsActive(account: string, did: string) {
  return Boolean(accounts().prepare("SELECT 1 FROM wallets WHERE account_id = ? AND did = ? AND revoked = 0").get(account, did));
}

export function activeWallets(account: string) {
  return accounts().prepare("SELECT did FROM wallets WHERE account_id = ? AND revoked = 0 ORDER BY did").all(account).map((row) => String(row.did));
}

export function linkWallet(account: string, approvingDid: string, newDid: string) {
  const result = accounts().prepare(`
    INSERT INTO wallets (did, account_id)
    SELECT ?, ? WHERE EXISTS (SELECT 1 FROM wallets WHERE did = ? AND account_id = ? AND revoked = 0)
    ON CONFLICT (did) DO NOTHING
  `).run(newDid, account, approvingDid, account);
  return result.changes === 1;
}

export function revokeWallet(account: string, approvingDid: string, targetDid: string) {
  // The approving wallet remains active, so this cannot remove the last wallet.
  const result = accounts().prepare(`
    UPDATE wallets SET revoked = 1
    WHERE did = ? AND account_id = ? AND revoked = 0 AND did <> ?
      AND EXISTS (SELECT 1 FROM wallets WHERE did = ? AND account_id = ? AND revoked = 0)
  `).run(targetDid, account, approvingDid, approvingDid, account);
  return result.changes === 1;
}
