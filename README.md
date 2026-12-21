# verifiable-log

[![npm](https://img.shields.io/npm/v/verifiable-log)](https://www.npmjs.com/package/verifiable-log) [![minzip](https://img.shields.io/bundlephobia/minzip/verifiable-log)](https://bundlephobia.com/package/verifiable-log) [![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](https://www.npmjs.com/package/verifiable-log?activeTab=dependencies)

Append-only, hash-chained audit log. Every entry commits to its predecessor — modifications, deletions, and reordering are detectable. Zero dependencies.

```ts
import { AuditChain, MemoryAuditStore } from 'verifiable-log';

const chain = new AuditChain({ store: new MemoryAuditStore() });

await chain.append({ action: 'invoice.created', id: 'inv_1', amount: 4900 });
await chain.append({ action: 'payment.settled', id: 'inv_1', tx: '0x…' });

const verdict = await chain.verify();
// { ok: true, length: 2, head: '9f3a…' }
```

## Why

Application logs answer "what happened". An audit chain answers "can you prove nothing was changed after the fact?" — the question compliance reviews, agent-safety audits, and dispute resolution actually ask.

Each entry is `{ seq, ts, data, prevHash, hash }` where `hash = SHA-256(seq | ts | data | prevHash)` over canonical JSON. Change one byte anywhere and `verify()` pinpoints the first broken link.

## Properties

- **Serialized appends** — concurrent `append()` calls queue; the chain cannot fork.
- **Pluggable storage** — implement `AuditStore` (`all()` + `append()`) for D1, Postgres, S3, SQLite. `MemoryAuditStore` for tests/dev.
- **Crash-safe** — a failed append leaves the chain untouched; the next append links to the last *persisted* entry.
- **O(1) appends** — the chain tail is cached after first load; appending never re-reads the full history (only `verify()` walks the chain, once).
- **Resume** — construct a new `AuditChain` over a store pre-loaded with prior entries and it continues the sequence.

## Honest limits

Hash chains are **tamper-evident, not tamper-proof**. Anyone who can rewrite the whole store can recompute every hash. For real assurance, anchor `head()` periodically somewhere the writer can't reach: a signed checkpoint, an external service, a printed log. The README of `effect-ledger` (same author) covers the same threat model for action outcomes.

## API

```ts
new AuditChain({ store, now? })
chain.append<T>(data: T): Promise<AuditEntry<T>>
chain.entries(): Promise<AuditEntry[]>
chain.head(): Promise<string>
chain.verify(): Promise<VerifyResult>
hashEntry(entry): Promise<string>   // for external checkpointing
stableStringify(v), sha256Hex(s)    // canonical encoding primitives
```

## Install

```sh
npm install verifiable-log
```

## Related packages

- [effect-ledger](https://github.com/Kopachelli/effect-ledger) — exactly-once execution
- [redact-log](https://github.com/Kopachelli/redact-log) — secret redaction

All by the same author; zero dependencies, MIT.
