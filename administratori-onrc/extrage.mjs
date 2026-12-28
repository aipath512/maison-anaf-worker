// administratori-onrc v1.0 - 2026-12-28
// Din od_reprezentanti_legali.csv (ONRC, set 02.09.2026) pastreaza DOAR numele si calitatea,
// numai pentru firmele cu CAEN principal cerut, in functiune. Nu scrie nume in jurnalul rularii (depozit public).
import fs from 'node:fs'; import readline from 'node:readline';
const { CLOUDFLARE_API_TOKEN: T, CLOUDFLARE_ACCOUNT_ID: A, CAEN, FISIER } = process.env;
if (!/^\d{4}$/.test(CAEN || '')) throw new Error('CAEN invalid');
const DB = '0d6de488-285f-458b-b4b0-5f9ac913c5f1';
const sql = async s => {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${A}/d1/database/${DB}/query`, { method: 'POST', headers: { Authorization: 'Bearer ' + T, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: s }) });
  const j = await r.json(); if (!j.success) throw new Error('D1 HTTP ' + r.status + ' ' + JSON.stringify(j.errors).slice(0, 200)); return j.result[0].results;
};
const firme = new Map((await sql(`SELECT DISTINCT o.cod_inmatriculare k, o.cui c FROM mf_bilant_2025 b JOIN onrc_firme o ON o.cui=b.cui AND o.coduri_stare='1048' WHERE b.caen_mf='${CAEN}'`)).map(r => [r.k.trim(), r.c]));
console.log('firme cautate', firme.size);
let col, randuri = 0; const out = new Map(), calitati = {};
for await (const l of readline.createInterface({ input: fs.createReadStream(FISIER, 'utf8'), crlfDelay: Infinity })) {
  const c = l.replace(/^\uFEFF/, '').split('^').map(x => x.trim().replace(/^"|"$/g, ''));
  if (!col) { console.log('coloane', c.join(' | ')); const g = r => c.findIndex(x => r.test(x)); col = { k: g(/^COD_INMATRICULARE$/i), n: g(/^(PERSOANA_IMPUTERNICITA|NUME|DENUMIRE)/i), q: g(/CALITATE/i) }; if (Math.min(col.k, col.n, col.q) < 0) throw new Error('coloane necunoscute'); continue; }
  randuri++; const cui = firme.get(c[col.k]); if (!cui || !c[col.n]) continue;
  const q = c[col.q] || ''; calitati[q] = (calitati[q] || 0) + 1; out.set([cui, c[col.n], q].join('^'), [cui, c[col.n], q]);
}
console.log('randuri citite', randuri, 'gasite', out.size, 'firme cu reprezentant', new Set([...out.values()].map(x => x[0])).size); console.log(calitati);
await sql('CREATE TABLE IF NOT EXISTS ff_administrator (cui INTEGER NOT NULL, nume TEXT NOT NULL, calitate TEXT NOT NULL, sursa TEXT NOT NULL, PRIMARY KEY(cui,nume,calitate)) WITHOUT ROWID');
const e = s => "'" + String(s).replace(/\0/g, '').replace(/'/g, "''") + "'", v = [...out.values()];
for (let i = 0; i < v.length; i += 300) await sql('INSERT OR REPLACE INTO ff_administrator VALUES ' + v.slice(i, i + 300).map(r => `(${Number(r[0])},${e(r[1])},${e(r[2])},'ONRC 2026-09-02')`).join(','));
console.log('scris in D1', v.length);
