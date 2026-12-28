// firmsfinder-administratori-onrc v1.1 - 2026-12-28
// Citeste pe bucati fisierul ONRC cu reprezentantii legali si pastreaza DOAR numele si calitatea,
// numai pentru firmele in functiune cu CAEN-ul principal cerut. Data si locul nasterii nu se salveaza.
const camp = x => x.trim().replace(/^"|"$/g, '').trim();
export async function pas(env, BUCATA = 24 * 1024 * 1024) {
  const db = env.DB, k = 'administratori_' + env.CAEN + '_' + env.FISIER;
  const st = JSON.parse((await db.prepare('SELECT valoare FROM ff_carteamare_stare WHERE cheie=?').bind(k).first())?.valoare || '{"poz":0,"randuri":0,"scrise":0}');
  if (st.gata) return 'gata';
  await db.prepare('CREATE TABLE IF NOT EXISTS ff_administrator (cui INTEGER NOT NULL, nume TEXT NOT NULL, calitate TEXT NOT NULL, sursa TEXT NOT NULL, PRIMARY KEY(cui,nume,calitate)) WITHOUT ROWID').run();
  const firme = new Map((await db.prepare("SELECT DISTINCT o.cod_inmatriculare k, o.cui c FROM mf_bilant_2025 b JOIN onrc_firme o ON o.cui=b.cui AND o.coduri_stare='1048' WHERE b.caen_mf=?").bind(env.CAEN).all()).results.map(r => [r.k.trim(), r.c]));
  const o = await env.RAW.get(env.FISIER, { range: { offset: st.poz, length: BUCATA } });
  if (!o) throw new Error('fisier lipsa in R2');
  const b = new Uint8Array(await o.arrayBuffer()), final = st.poz + b.length >= o.size;
  const taie = final ? b.length : b.lastIndexOf(10) + 1;
  if (!taie) throw new Error('niciun rand complet in bucata');
  const linii = new TextDecoder('utf-8').decode(b.subarray(0, taie)).split('\n');
  if (!st.col) {
    const h = linii.shift().replace(/^\uFEFF/, '').split('^').map(camp), g = r => h.findIndex(x => r.test(x));
    st.antet = h; st.col = [g(/^COD_INMATRICULARE$/i), g(/^(PERSOANA_IMPUTERNICITA|NUME|DENUMIRE)/i), g(/CALITATE/i)];
    if (Math.min(...st.col) < 0) throw new Error('coloane necunoscute: ' + h.join('|'));
  }
  const [ck, cn, cq] = st.col, out = new Map();
  for (const l of linii) {
    if (!l) continue; st.randuri++;
    const c = l.split('^'), cui = firme.get(camp(c[ck] || ''));
    if (cui && camp(c[cn] || '')) out.set([cui, camp(c[cn]), camp(c[cq] || '')].join('^'), [cui, camp(c[cn]), camp(c[cq] || '')]);
  }
  const v = [...out.values()], s = [];
  for (let i = 0; i < v.length; i += 25) { const p = v.slice(i, i + 25); s.push(db.prepare('INSERT OR REPLACE INTO ff_administrator VALUES ' + p.map(() => '(?,?,?,?)').join(',')).bind(...p.flatMap(r => [...r, env.SURSA]))); }
  st.poz += taie; st.scrise += v.length; if (final) st.gata = true;
  s.push(db.prepare('INSERT INTO ff_carteamare_stare(cheie,valoare) VALUES(?1,?2) ON CONFLICT(cheie) DO UPDATE SET valoare=?2').bind(k, JSON.stringify(st)));
  await db.batch(s);
  return `${st.poz}/${o.size} randuri=${st.randuri} scrise=${st.scrise}`;
}
export default { async scheduled(e, env) { console.log(await pas(env)); } };
