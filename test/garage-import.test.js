// Garage one-off imports: added once, never twice, and never over something already typed in by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kamrads-gimport-'));
process.env.DASH_USER = 'aaron'; process.env.DASH_PASS = 'a'; process.env.DASH_USERS = 'matthew:m';
process.env.DIGEST_TZ = 'Australia/Perth';

const g = await import('../src/garage/store.js');
const { runImports } = await import('../src/garage/imports.js');

test('the real import files read cleanly and land under the main login', () => {
  const done = runImports();
  assert.ok(done.length >= 2, JSON.stringify(done));
  const { assets } = g.listFor('aaron');
  const rxp = assets.find(a => a.rego === 'GH836');
  assert.equal(rxp.owner, 'aaron'); assert.equal(rxp.ident, 'CA-YDV01300J718'); assert.equal(rxp.meterValue, 95); assert.equal(rxp.year, 2018);
  const svc = rxp.dues.find(d => d.kind === 'service');
  assert.equal(svc.dueMeter, 105); assert.equal(svc.left, 10); assert.equal(svc.state, 'soon'); assert.equal(svc.provider, 'Mandurah Jetskis');
  const k230 = assets.find(a => a.rego === 'GK722');
  assert.equal(k230.meterValue, 100); assert.equal(k230.ident, 'CA-YDV37670H819');
  assert.equal(g.listFor('matthew').assets.length, 0, 'not in anyone else\'s garage');
  assert.equal(runImports().length, 0, 'second start: nothing again');
});

test('once only, even after a delete; something already typed in is left alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gimp-'));
  g.createAsset('aaron', { kind: 'car', name: 'Typed in first', rego: 'ABC 123' });
  fs.writeFileSync(path.join(dir, 'x.json'), JSON.stringify([
    { key: 'dup', asset: { kind: 'car', name: 'From file', rego: 'abc123' } },
    { key: 'new', asset: { kind: 'boat', name: 'Tinny', rego: 'TT1' }, dues: { tyres: { label: 'Trailer tyres', due_date: '2027-06-01' } } },
    { key: 'bad', asset: { kind: 'car', name: '' } },
  ]));
  const done = runImports(dir);
  assert.deepEqual(done.map(d => [d.key, d.added]), [['x.json:dup', false], ['x.json:new', true]]);
  const tinny = g.listFor('aaron').assets.find(a => a.name === 'Tinny');
  assert.ok(tinny.dues.some(d => d.label === 'Trailer tyres' && d.dueDate === '2027-06-01'), 'a due kind the preset lacks is added');
  assert.ok(!g.listFor('aaron').assets.some(a => a.name === 'From file'));
  g.deleteAsset('aaron', tinny.id);
  assert.deepEqual(runImports(dir).map(d => d.key), [], 'deleted stays deleted; the bad one keeps failing quietly');
});

test('an update changes one already there, once; waits if it is not there yet', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gupd-'));
  fs.writeFileSync(path.join(dir, 'u.json'), JSON.stringify([
    { key: 'batt', update: { rego: 'ZZ 999' }, asset: { kept_at: 'Shed' }, dues: { battery: { notes: 'Predator, on a CTEK' }, tyres: { due_date: '2027-01-31' } } },
  ]));
  assert.deepEqual(runImports(dir), [], 'not there yet');
  const id = g.createAsset('matthew', { kind: 'jetski', name: 'Yellow', rego: 'ZZ999' });
  const done = runImports(dir);
  assert.deepEqual(done.map(d => [d.key, d.updated]), [['u.json:batt', true]]);
  const a = g.assetView('aaron', id);
  assert.equal(a.keptAt, 'Shed'); assert.equal(a.owner, 'matthew', 'stays with its owner');
  assert.equal(a.dues.find(d => d.kind === 'battery').notes, 'Predator, on a CTEK');
  assert.equal(a.dues.find(d => d.kind === 'tyres').dueDate, '2027-01-31');
  g.updateDue('aaron', a.dues.find(d => d.kind === 'battery').id, { notes: 'changed on the page' });
  assert.deepEqual(runImports(dir), [], 'once only: a later edit on the page stands');
});
