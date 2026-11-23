// The Vault as the backend describes it (`sandboxes/vault.py`). The page never holds a saved
// value: a key shows its last four characters, a password nothing.

export type VaultKind = "key" | "login" | "details";

export type VaultUse = { agentId: string; ts: number; what: string };

export type VaultItem = {
  id: string;
  kind: VaultKind;
  /** Key: the environment variable. Login and details: a label. */
  name: string;
  note: string;
  hosts: string[];
  site: string;
  match: "address" | "site";
  username: string;
  fields: string[];
  agents: "all" | string[];
  hint: string;
  createdAt: number;
  updatedAt: number;
  uses: VaultUse[];
  synced: boolean;
  syncError: string;
};

export type NewVaultItem = {
  kind: VaultKind;
  name: string;
  note?: string;
  hosts?: string[];
  site?: string;
  match?: "address" | "site";
  username?: string;
  agents?: "all" | string[];
  value?: string;
  details?: Record<string, string>;
};

export type VaultPatch = Partial<Omit<NewVaultItem, "kind">>;

/** An agent's request for a key, as it arrives on an approval. */
export type VaultRequest = { name: string; why: string; hosts: string[] };

export const DETAIL_FIELDS: [string, string][] = [
  ["name", "Full name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["company", "Company"],
  ["address", "Street address"],
  ["city", "City"],
  ["postcode", "Postcode"],
  ["country", "Country"],
  ["taxId", "Tax ID"],
];

export const isVaultAskId = (approvalId: string): boolean => approvalId.startsWith("secret-");
