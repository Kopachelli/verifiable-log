// Agent action trail: append-only, verifiable, resumable.
import { AuditChain, MemoryAuditStore } from '../dist/esm/index.js';

const store = new MemoryAuditStore();
const chain = new AuditChain({ store });

// Simulate an agent run
await chain.append({ actor: 'agent-7', action: 'tool.call', tool: 'http.request', args: { url: 'https://api.example.com' } });
await chain.append({ actor: 'agent-7', action: 'tool.result', ok: true, bytes: 1833 });
await chain.append({ actor: 'human', action: 'approval.granted', scope: 'payments.write' });

console.log('head:', await chain.head());
console.log('verify:', await chain.verify());

// Tamper simulation: rewrite history in the store
const all = await chain.entries();
all[1].data.ok = false; // attacker flips the result
const tampered = new AuditChain({ store: new MemoryAuditStore({ entries: all }) });
console.log('after tamper:', await tampered.verify());
