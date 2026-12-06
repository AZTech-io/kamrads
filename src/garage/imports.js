// One-off imports into the Garage, for items added from here rather than on the page (e.g. read off photos).
// Each file in src/garage/imports/ runs once when the server starts. Each item is imported once, ever:
// deleting it on the page later doesn't bring it back. If the same rego or HIN is already in someone's
// garage (typed in by hand first), it's left alone.
// An item with "update": { "rego": "..." } (or "ident") changes one that's already there instead: its
// "asset" fields, "dues" and "logs" are applied once. If it isn't there yet, it waits for the next start.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../db.js';
import { log } from '../log.js';
import * as g from './store.js';

db.exec('CREATE TABLE IF NOT EXISTS garage_imports (key TEXT PRIMARY KEY, asset_id INTEGER, at INTEGER NOT NULL)');
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'imports');
const seen = db.prepare('SELECT 1 FROM garage_imports WHERE key = ?');
const mark = db.prepare('INSERT INTO garage_imports (key, asset_id, at) VALUES (?, ?, ?)');
const byRego = db.prepare('SELECT id FROM garage_assets WHERE upper(replace(rego, \' \', \'\')) = upper(replace(?, \' \', \'\'))');
const byIdent = db.prepare('SELECT id FROM garage_assets WHERE upper(ident) = upper(?)');
const dueOf = db.prepare('SELECT id FROM garage_dues WHERE asset_id = ? AND kind = ?');

export function runImports(dir = DIR) {
  if (!fs.existsSync(dir)) return [];
  const done = [];
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    let items;
    try { items = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); } catch (e) { log.warn('garage', `import ${file}: ${e.message}`); continue; }
    for (const it of items) {
      const key = `${file}:${it.key}`;
      if (seen.get(key)) continue;
      try {
        if (it.update) {
          const t = (it.update.rego && byRego.get(it.update.rego)) || (it.update.ident && byIdent.get(it.update.ident));
          if (!t) { log.info('garage', `import ${key}: nothing with that rego / HIN yet, will try again`); continue; }
          const by = g.mainUser();
          if (it.asset) g.updateAsset(by, t.id, it.asset);
          for (const [kind, patch] of Object.entries(it.dues || {})) {
            const d = dueOf.get(t.id, kind);
            if (d) g.updateDue(by, d.id, patch); else g.addDue(by, t.id, { kind, ...patch });
          }
          for (const l of it.logs || []) g.addLog(by, t.id, l);
          mark.run(key, t.id, Date.now());
          done.push({ key, id: t.id, updated: true });
          log.info('garage', `import ${key}: updated #${t.id}`);
          continue;
        }
        const a = it.asset || {};
        const dup = (a.rego && byRego.get(a.rego)) || (a.ident && byIdent.get(a.ident));
        let id = dup?.id ?? null;
        if (!dup) {
          const owner = String(it.owner || g.mainUser()).toLowerCase();
          id = g.createAsset(owner, a);
          for (const [kind, patch] of Object.entries(it.dues || {})) {
            const d = dueOf.get(id, kind);
            if (d) g.updateDue(owner, d.id, patch); else g.addDue(owner, id, { kind, ...patch });
          }
          for (const l of it.logs || []) g.addLog(owner, id, l);
        }
        mark.run(key, id, Date.now());
        done.push({ key, id, added: !dup });
        log.info('garage', `import ${key}: ${dup ? 'already in the garage, left alone' : 'added'} (#${id})`);
      } catch (e) { log.warn('garage', `import ${key}: ${e.message}`); }
    }
  }
  return done;
}
