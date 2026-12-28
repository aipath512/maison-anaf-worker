import { DatabaseSync } from 'node:sqlite'; import assert from 'node:assert'; import { pas } from './index.js';
const q = new DatabaseSync(':memory:'); q.exec("CREATE TABLE ff_carteamare_stare(cheie TEXT PRIMARY KEY,valoare TEXT);CREATE TABLE mf_bilant_2025(cui,caen_mf);CREATE TABLE onrc_firme(cui,cod_inmatriculare,coduri_stare);INSERT INTO mf_bilant_2025 VALUES(1,'6920'),(2,'6920'),(3,'4322');INSERT INTO onrc_firme VALUES(1,'J1','1048'),(2,'J2','1048'),(3,'J3','1048')");
const w = (s, a = []) => ({ bind: (...b) => w(s, b), first: async () => q.prepare(s).get(...a) ?? null, all: async () => ({ results: q.prepare(s).all(...a) }), run: async () => q.prepare(s).run(...a) });
const f = new TextEncoder().encode('\uFEFFCOD_INMATRICULARE^PERSOANA_IMPUTERNICITA^CALITATE^DATA_NASTERE\r\nJ1^ȘTEFĂNESCU ION^administrator^1.1.1970\r\nJ3^X^administrator^x\r\nJ2^Țîru Ana^administrator^x\r\nJ2^Țîru Ana^administrator^x\r\nJ2^POP D\'ANA^lichidator^x');
const env = { CAEN: '6920', FISIER: 'f', SURSA: 's', DB: { prepare: s => w(s), batch: async l => { for (const x of l) await x.run(); } }, RAW: { get: async (_, { range: r }) => ({ size: f.length, arrayBuffer: async () => f.slice(r.offset, r.offset + r.length).buffer }) } };
let n = 0, r; while ((r = await pas(env, 90)) !== 'gata' && n++ < 20);
const t = q.prepare('SELECT cui,nume,calitate FROM ff_administrator ORDER BY 1,2').all().map(x => Object.values(x).join('|'));
assert.deepEqual(t, ['1|ȘTEFĂNESCU ION|administrator', "2|POP D'ANA|lichidator", '2|Țîru Ana|administrator']); console.log('OK', n);
