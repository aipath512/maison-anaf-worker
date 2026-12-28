// firmsfinder-completare-carteamare v1.1 - 2026-12-28 (cereri distribuite uniform pe minut)
// Ia CUI-uri din coada FirmsFinder, cere fisa de la carteamare.ro (1 apel pe firma) si o salveaza cu sursa si data.
// Stari in coada: 0 = de facut, 1 = in lucru, 2 = gata, 3 = abandonat (404 sau 3 esecuri).
const API = 'https://carteamare.ro/api/v1/companies/';

async function citeste(db, cheie) {
  return (await db.prepare('SELECT valoare FROM ff_carteamare_stare WHERE cheie=?').bind(cheie).first())?.valoare;
}
const scrie = (db, cheie, valoare) => db.prepare(
  'INSERT INTO ff_carteamare_stare(cheie,valoare) VALUES(?1,?2) ON CONFLICT(cheie) DO UPDATE SET valoare=?2').bind(cheie, String(valoare));
const aduna = (db, cheie, n) => db.prepare(
  'INSERT INTO ff_carteamare_stare(cheie,valoare) VALUES(?1,?2) ON CONFLICT(cheie) DO UPDATE SET valoare=CAST(valoare AS INTEGER)+?2').bind(cheie, n);

function salveaza(db, cui, f, acum) {
  const pm = f.public_money || {}, sc = pm.state_contracts || {}, ue = pm.eu_funds || {}, as = pm.state_aid || {};
  const v = x => (x === undefined ? null : x);
  return [
    db.prepare(`INSERT OR REPLACE INTO ff_carteamare_firma VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      cui, v(f.website?.domain), v(f.website?.source?.url), v(f.phone), v(f.debts?.total),
      v(sc.contracts_alone), v(sc.value_alone), v(sc.direct_purchases), v(sc.value_direct_purchases),
      v(ue.projects), v(ue.value), v(as.awards), v(as.value),
      Array.isArray(f.licences) ? f.licences.length : null,
      JSON.stringify(f), 'CarteaMare (carteamare.ro)', new Date(acum).toISOString()),
    db.prepare('UPDATE ff_carteamare_coada SET stare=2, eroare=NULL WHERE cui=?').bind(cui),
  ];
}
const esec = (db, cui, eroare, definitiv) => db.prepare(
  'UPDATE ff_carteamare_coada SET incercari=incercari+1, eroare=?2, stare=CASE WHEN ?3 OR incercari>=2 THEN 3 ELSE 0 END WHERE cui=?1')
  .bind(cui, eroare, definitiv ? 1 : 0);
const elibereaza = (db, cui) => db.prepare('UPDATE ff_carteamare_coada SET stare=0 WHERE cui=? AND stare=1').bind(cui);

export async function ruleaza(env, acum = Date.now()) {
  const db = env.DB, cheie = env.CARTEAMARE_API_KEY;
  if (!cheie) return 'fara cheie';
  if (acum < Number(await citeste(db, 'pauza_pana_la') || 0)) return 'pauza';
  const luna = 'apeluri_' + new Date(acum).toISOString().slice(0, 7);
  const ramase = Number(env.PE_LUNA) - Number(await citeste(db, luna) || 0);
  const n = Math.min(Number(env.PE_MINUT), ramase);
  if (n <= 0) return 'cota lunii consumata';

  // Randurile ramase "in lucru" peste 10 minute (rulare intrerupta) se reiau.
  await db.prepare('UPDATE ff_carteamare_coada SET stare=0 WHERE stare=1 AND luat_la<?').bind(acum - 600000).run();
  const lot = (await db.prepare(
    'UPDATE ff_carteamare_coada SET stare=1, luat_la=?1 WHERE cui IN (SELECT cui FROM ff_carteamare_coada WHERE stare=0 ORDER BY ord LIMIT ?2) RETURNING cui'
  ).bind(acum, n).all()).results.map(r => r.cui);
  if (!lot.length) return 'coada goala';

  const scrieri = [];
  let apeluri = 0, gata = 0, pauza = 0, motiv = '', i = 0;
  const start = Date.now(), pas = Number(env.PAS_MS ?? 1100);
  const lucrator = async () => {
    while (i < lot.length) {
      const k = i++, cui = lot[k];
      const asteapta = start + k * pas - Date.now();
      if (!pauza && asteapta > 0) await new Promise(ok => setTimeout(ok, asteapta));
      if (pauza) { scrieri.push(elibereaza(db, cui)); continue; }
      try {
        apeluri++;
        const r = await fetch(API + cui, {
          headers: { 'X-API-Key': cheie, Accept: 'application/json', 'User-Agent': 'FirmsFinder/1.0 (+https://firmsfinder.eu; contact@aiventure.ro)' },
          signal: AbortSignal.timeout(15000),
        });
        if (r.ok) {
          const f = (await r.json())?.data;
          if (Number(f?.cui) !== Number(cui)) scrieri.push(esec(db, cui, 'raspuns fara CUI-ul cerut'));
          else { scrieri.push(...salveaza(db, cui, f, acum)); gata++; }
        } else if (r.status === 429) {
          const s = Math.min(Math.max(Number(r.headers.get('Retry-After')) || 120, 60), 32 * 86400);
          pauza = acum + s * 1000; motiv = '429, reluare dupa ' + s + ' s';
          scrieri.push(elibereaza(db, cui));
        } else if (r.status === 401 || r.status === 403) {
          pauza = acum + 3600000; motiv = 'cheie refuzata: HTTP ' + r.status;
          scrieri.push(elibereaza(db, cui));
        } else scrieri.push(esec(db, cui, 'HTTP ' + r.status, r.status === 404));
      } catch (e) { scrieri.push(esec(db, cui, String(e?.name || e).slice(0, 80))); }
    }
  };
  await Promise.all([lucrator(), lucrator(), lucrator()]);

  scrieri.push(aduna(db, luna, apeluri), scrie(db, 'ultima_rulare', new Date(acum).toISOString() + ' gata=' + gata + '/' + lot.length + (motiv ? ' ' + motiv : '')));
  if (pauza) scrieri.push(scrie(db, 'pauza_pana_la', pauza));
  await db.batch(scrieri);
  return `gata ${gata}/${lot.length} ${motiv}`.trim();
}

export default {
  async scheduled(event, env, ctx) { console.log(await ruleaza(env)); },
};
