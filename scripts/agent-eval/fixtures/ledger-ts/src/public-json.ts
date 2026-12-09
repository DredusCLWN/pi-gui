import type { Entry } from "./ledger.ts";

export function toPublicJson(entry: Entry): string {
  return JSON.stringify({ id: entry.id, amount: entry.amount, currency: entry.currency });
}
