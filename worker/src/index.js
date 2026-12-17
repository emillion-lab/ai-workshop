// Cloudflare entry: the HTTP handler and the Gate Durable Object (SQLite-backed, no KV).
import { DurableObject } from 'cloudflare:workers';
import { handle, GateCore } from './core.js';

export class Gate extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.core = new GateCore(ctx, env); }
  fetch(request) { return this.core.fetch(request); }
}

export default { fetch: (request, env) => handle(request, env) };
