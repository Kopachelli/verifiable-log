export interface AuditEntry<T = unknown> {
  /** Monotonic sequence number, starting at 0. */
  seq: number;
  /** Append time, epoch ms. */
  ts: number;
  /** Application payload. */
  data: T;
  /** Hex SHA-256 of the previous entry; 'GENESIS' for seq 0. */
  prevHash: string;
  /** Hex SHA-256 over seq|ts|data|prevHash (canonical encoding). */
  hash: string;
}

/**
```
 * Pluggable persistence. Implementations must return entries in seq order
 * and support atomic append (the chain assigns seq/prevHash/hash itself).
 */
export interface AuditStore {
  /** All entries in seq order. */
  all(): Promise<AuditEntry[]>;
  /** Persist one fully-formed entry. Must not allow mutation of prior entries. */
  append(entry: AuditEntry): Promise<void>;
  /**
   * The highest-seq entry, or null when empty. Optional fast path: when
   * present, the chain uses it instead of scanning all() on every append.
   * Implement this — unindexed all() scans make appends O(n) each.
   */
  last?(): Promise<AuditEntry | null>;
}

export interface MemoryAuditStoreOptions {
  /** Pre-seed entries (e.g. loading a persisted chain). */
  entries?: AuditEntry[];
}

export class MemoryAuditStore implements AuditStore {
  private readonly entries: AuditEntry[];

  constructor(options: MemoryAuditStoreOptions = {}) {
    this.entries = [...(options.entries ?? [])];
  }

  async all(): Promise<AuditEntry[]> {
    return [...this.entries];
  }

  async last(): Promise<AuditEntry | null> {
    return this.entries.length ? this.entries[this.entries.length - 1] : null;
  }

  async append(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }

  get length(): number {
    return this.entries.length;
  }
}

export type VerifyResult =
  | { ok: true; length: number; head: string }
  | { ok: false; reason: 'seq-gap' | 'prev-hash-mismatch' | 'hash-mismatch' | 'empty-tamper'; index: number; expected?: string; actual?: string };
