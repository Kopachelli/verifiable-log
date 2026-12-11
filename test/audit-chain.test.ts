import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuditChain, MemoryAuditStore, GENESIS_HASH, hashEntry } from '../dist/esm/index.js';
import type { AuditEntry, AuditStore } from '../dist/esm/index.js';

const make = (entries?: AuditEntry[]) =>
  new AuditChain({ store: new MemoryAuditStore({ entries }), now: () => 1000 });

test('append assigns seq, links prevHash, and verifies', async () => {
  const chain = make();
  const e1 = await chain.append({ action: 'charge', amount: 5 });
  const e2 = await chain.append({ action: 'refund', amount: 5 });
  assert.equal(e1.seq, 0);
  assert.equal(e1.prevHash, GENESIS_HASH);
  assert.equal(e2.seq, 1);
  assert.equal(e2.prevHash, e1.hash);
  assert.match(e1.hash, /^[0-9a-f]{64}$/);
  const v = await chain.verify();
  assert.deepEqual(v, { ok: true, length: 2, head: e2.hash });
});

test('detects modified payload', async () => {
  const chain = make();
  await chain.append({ n: 1 });
  await chain.append({ n: 2 });
  const all = await chain.entries();
  (all[0] as any).data = { n: 999 };
  const store = new MemoryAuditStore({ entries: all });
  const tampered = new AuditChain({ store });
  const v = await tampered.verify();
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.reason, 'hash-mismatch');
});

test('detects deleted middle entry', async () => {
  const chain = make();
  await chain.append({ n: 1 });
  await chain.append({ n: 2 });
  await chain.append({ n: 3 });
  const all = await chain.entries();
  const store = new MemoryAuditStore({ entries: [all[0], all[2]] });
  const v = await new AuditChain({ store }).verify();
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.reason, 'seq-gap');
});

test('detects reordered entries', async () => {
  const chain = make();
  await chain.append({ n: 1 });
  await chain.append({ n: 2 });
  const all = await chain.entries();
  const store = new MemoryAuditStore({ entries: [all[1], all[0]] });
  const v = await new AuditChain({ store }).verify();
  assert.equal(v.ok, false);
});

test('detects forged prevHash', async () => {
  const chain = make();
  await chain.append({ n: 1 });
  const all = await chain.entries();
  (all[0] as any).prevHash = 'deadbeef';
  const v = await new AuditChain({ store: new MemoryAuditStore({ entries: all }) }).verify();
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.reason, 'prev-hash-mismatch');
});

test('concurrent appends serialize, never fork', async () => {
  const chain = make();
  const entries = await Promise.all(
    Array.from({ length: 20 }, (_, i) => chain.append({ i }))
  );
  const seqs = entries.map((e) => e.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, Array.from({ length: 20 }, (_, i) => i));
  const v = await chain.verify();
  assert.equal(v.ok, true);
});

test('resumes from existing store contents', async () => {
  const chain1 = make();
  await chain1.append({ a: 1 });
  const saved = await chain1.entries();
  const chain2 = new AuditChain({ store: new MemoryAuditStore({ entries: saved }) });
  const e = await chain2.append({ a: 2 });
  assert.equal(e.seq, 1);
  assert.equal(e.prevHash, saved[0].hash);
  assert.equal((await chain2.verify()).ok, true);
});

test('failed append does not corrupt chain', async () => {
  class FlakyStore implements AuditStore {
    private inner = new MemoryAuditStore();
    failNext = false;
    async all() { return this.inner.all(); }
    async append(e: AuditEntry) {
      if (this.failNext) { this.failNext = false; throw new Error('disk full'); }
      return this.inner.append(e);
    }
  }
  const store = new FlakyStore();
  const chain = new AuditChain({ store });
  await chain.append({ ok: 1 });
  store.failNext = true;
  await assert.rejects(chain.append({ bad: 1 }), /disk full/);
  const e = await chain.append({ ok: 2 });
  assert.equal(e.seq, 1);
  assert.equal((await chain.verify()).ok, true);
});

test('hashEntry is deterministic regardless of key order', async () => {
  const e: AuditEntry = { seq: 0, ts: 1, data: { b: 1, a: 2 }, prevHash: GENESIS_HASH, hash: '' };
  const h1 = await hashEntry(e);
  const h2 = await hashEntry({ ...e, data: { a: 2, b: 1 } });
  assert.equal(h1, h2);
});

test('appends do not rescan the store (tail cache)', async () => {
  const store = new MemoryAuditStore();
  let allCalls = 0;
  const origAll = store.all.bind(store);
  store.all = async () => { allCalls++; return origAll(); };
  const chain = new AuditChain({ store });
  for (let i = 0; i < 50; i++) await chain.append({ n: i });
  // Before 0.2.0 every append called store.all() — 50 scans for 50 appends.
  // Now: one discovery scan at most (zero when the store implements last()).
  assert.equal(allCalls, 0);
  assert.equal(store.length, 50);
  const v = await chain.verify();
  assert.equal(v.ok, true);
});

test('chain over a pre-seeded store continues the sequence', async () => {
  const first = new AuditChain({ store: new MemoryAuditStore() });
  const e = await first.append({ n: 0 });
  // Simulate reload: seed a new store with the persisted entries.
  const store = new MemoryAuditStore({ entries: [e] });
  const chain = new AuditChain({ store });
  const e2 = await chain.append({ n: 1 });
  assert.equal(e2.seq, 1);
  assert.equal(e2.prevHash, e.hash);
  const v = await chain.verify();
  assert.equal(v.ok, true);
});
