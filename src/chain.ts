import { stableStringify, sha256Hex } from './canonical.js';
import type { AuditEntry, AuditStore, VerifyResult } from './types.js';

export const GENESIS_HASH = 'GENESIS';

export interface AuditChainOptions {
  store: AuditStore;
  /** Injectable clock. Default Date.now. */
  now?: () => number;
}

/**
 * Append-only, hash-chained audit log.
 *
 * Each entry's hash commits to seq, timestamp, payload, and the previous
 * entry's hash. Editing, deleting, or reordering any entry breaks the chain
 * and is detected by verify().
 *
 * Tamper-evidence, not tamper-proofing: an attacker who can rewrite the whole
 * store can recompute hashes. For stronger guarantees, periodically anchor
 * the head hash somewhere the writer cannot reach (signed checkpoint,
 * external service, printed log).
 */
export class AuditChain {
  private readonly store: AuditStore;
  private readonly now: () => number;
  private tailPromise: Promise<AuditEntry | null> = Promise.resolve(null);

  constructor(options: AuditChainOptions) {
    this.store = options.store;
    this.now = options.now ?? Date.now;
  }

  /**
   * Append `data` and return the stored entry. Appends are serialized so
   * concurrent callers cannot fork the chain.
   */
  async append<T = unknown>(data: T): Promise<AuditEntry<T>> {
    const run = this.tailPromise.then(() => this.appendInner(data));
    this.tailPromise = run.then(
      () => null,
      () => null
    );
    return run;
  }

  private async appendInner<T>(data: T): Promise<AuditEntry<T>> {
    const all = await this.store.all();
    const prev = all.length ? all[all.length - 1] : null;
    const seq = prev ? prev.seq + 1 : 0;
    const entry: AuditEntry<T> = {
      seq,
      ts: this.now(),
      data,
      prevHash: prev ? prev.hash : GENESIS_HASH,
      hash: '',
    };
    entry.hash = await hashEntry(entry);
    await this.store.append(entry);
    return entry;
  }

  /** All entries in order. */
  async entries(): Promise<AuditEntry[]> {
    return this.store.all();
  }

  /** Current head hash, or GENESIS_HASH when empty. */
  async head(): Promise<string> {
    const all = await this.store.all();
    return all.length ? all[all.length - 1].hash : GENESIS_HASH;
  }

  /**
   * Recompute every hash and linkage. Returns the first inconsistency found.
   */
  async verify(): Promise<VerifyResult> {
    const all = await this.store.all();
    let prevHash = GENESIS_HASH;
    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      if (e.seq !== i) {
        return { ok: false, reason: 'seq-gap', index: i, expected: String(i), actual: String(e.seq) };
      }
      if (e.prevHash !== prevHash) {
        return { ok: false, reason: 'prev-hash-mismatch', index: i, expected: prevHash, actual: e.prevHash };
      }
      const expected = await hashEntry(e);
      if (e.hash !== expected) {
        return { ok: false, reason: 'hash-mismatch', index: i, expected, actual: e.hash };
      }
      prevHash = e.hash;
    }
    return { ok: true, length: all.length, head: prevHash };
  }
}

/** Hash over the entry's committed fields (hash itself excluded). */
export async function hashEntry<T>(entry: AuditEntry<T>): Promise<string> {
  return sha256Hex(stableStringify({
    seq: entry.seq,
    ts: entry.ts,
    data: entry.data,
    prevHash: entry.prevHash,
  }));
}
