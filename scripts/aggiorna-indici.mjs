// Aggiorna data/dati.json con gli indici mensili appena pubblicati dalle fonti ufficiali.
// Lo lancia ogni giorno GitHub Actions (.github/workflows/aggiorna-dati.yml); l'app scarica dati.json all'apertura.
//   node scripts/aggiorna-indici.mjs [data/dati.json]
// Regole: scrive solo valori che superano i controlli; un mese già presente non viene mai riscritto;
// i problemi finiscono in avvisi.txt (il workflow allora fallisce e GitHub manda un'email).
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { MESI, leggiFasce, leggiBollettino, aSmc } from "./indici-fonti.mjs";

const FILE = process.argv[2] || "data/dati.json";
const oggi = new Date();
const d = JSON.parse(readFileSync(FILE, "utf8"));
const ind = d.indici;
const avvisi = [], fatti = [];
const ym = (a, m) => `${a}-${String(m).padStart(2, "0")}`;
const p2 = (n) => String(n).padStart(2, "0");

async function scaricaPdf(url) {
  const r = await fetch(url, { headers: { "User-Agent": "simulatore-bollette (github.com/Trinka90/simulatore-bollette)" } });
  if (!r.ok) return null;
  const buf = new Uint8Array(await r.arrayBuffer());
  if (String.fromCharCode(...buf.slice(0, 4)) !== "%PDF") return null;
  const doc = await getDocument({ data: buf, isEvalSupported: false, useSystemFonts: true }).promise;
  let testo = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    testo += c.items.map((x) => x.str).join(" ") + "\n";
  }
  return testo;
}

// ---------------------------------------------------------------- PUN per fascia (GME)
async function punGme(anno, mese) {
  // Il nome del file contiene la data di pubblicazione (di solito i primi giorni del mese dopo).
  const pa = mese === 12 ? anno + 1 : anno, pm = mese === 12 ? 1 : mese + 1;
  const date = [];
  for (let g = 1; g <= 15; g++) date.push(`${pa}${p2(pm)}${p2(g)}`);
  for (let g = 25; g <= new Date(anno, mese, 0).getDate(); g++) date.push(`${anno}${p2(mese)}${p2(g)}`);
  for (const dt of date) {
    if (dt > `${oggi.getFullYear()}${p2(oggi.getMonth() + 1)}${p2(oggi.getDate())}`) continue;
    for (const lingua of ["it-IT", "en-US"]) {
      const url = `https://www.mercatoelettrico.org/Portals/0/Documents/${lingua}/${dt}Prezzomedioperfasce${MESI[mese - 1]}${anno}.pdf`;
      const testo = await scaricaPdf(url).catch(() => null);
      if (!testo) continue;
      return { valori: leggiFasce(testo, anno, mese), url };
    }
  }
  return null;
}

// ---------------------------------------------------------------- gas (Bollettino ARERA)
const urlBollettino = (dt) => `https://www.arera.it/fileadmin/home/slider/bollettino_vigilanza_energetica/Bollettino_vigilanza_energetica_${dt.getFullYear()}${p2(dt.getMonth() + 1)}${p2(dt.getDate())}.pdf`;
const bollettini = new Map();
async function bollettino(dt) {
  const k = dt.toISOString().slice(0, 10);
  if (!bollettini.has(k)) bollettini.set(k, await scaricaPdf(urlBollettino(dt)).then((t) => (t ? { ...leggiBollettino(t), data: k, url: urlBollettino(dt) } : null)).catch(() => null));
  return bollettini.get(k);
}

/** Media mensile IG Index, presa da un bollettino la cui colonna mensile è davvero quel mese:
 *  il PUN della stessa colonna deve coincidere con il PUN GME del mese (verifica dell'etichetta). */
async function gasArera(anno, mese, punF0) {
  const giorni = [3, 5, 7, 10, 12, 15, 18, 21, 24, 27];
  for (const g of giorni) {
    const dt = new Date(mese === 12 ? anno + 1 : anno, mese === 12 ? 0 : mese, g);
    if (dt > oggi) break;
    const b = await bollettino(dt);
    if (!b?.mese || b.ig == null || b.pun == null) continue;
    if (b.mese.anno !== anno || b.mese.mese !== mese) continue;
    if (Math.abs(b.pun - punF0 * 1000) > 0.15) { avvisi.push(`Bollettino ${b.data}: colonna «${MESI[mese - 1]} ${anno}» con PUN ${b.pun} diverso dal GME (${(punF0 * 1000).toFixed(2)}): scartato`); continue; }
    if (!(b.ig > 5 && b.ig < 500)) continue;
    return { psv: aSmc(b.ig), ig: b.ig, url: b.url, data: b.data };
  }
  return null;
}

// ---------------------------------------------------------------- mesi da completare
const mesiDa = (serie) => {
  const out = [];
  const [ua, um] = Object.keys(serie).sort().at(-1).split("-").map(Number);
  let a = ua, m = um + 1;
  for (;;) {
    if (m > 12) { a++; m = 1; }
    if (a > oggi.getFullYear() || (a === oggi.getFullYear() && m >= oggi.getMonth() + 1)) break;
    out.push([a, m]); m++;
  }
  return out;
};
const giorniDallaFine = (a, m) => (oggi - new Date(a, m, 1)) / 864e5;

for (const [a, m] of mesiDa(ind.pun.mesi)) {
  const r = await punGme(a, m);
  if (!r) { if (giorniDallaFine(a, m) > 8) avvisi.push(`PUN di ${MESI[m - 1]} ${a}: PDF GME non trovato`); break; }
  ind.pun.mesi[ym(a, m)] = { ...r.valori, _nota: `GME, prezzo medio per fasce ${MESI[m - 1]} ${a}` };
  fatti.push(`PUN ${ym(a, m)}: F0 ${r.valori.F0} F1 ${r.valori.F1} F2 ${r.valori.F2} F3 ${r.valori.F3} (${r.url})`);
}

for (const [a, m] of mesiDa(ind.psv.mesi)) {
  const pun = ind.pun.mesi[ym(a, m)];
  if (!pun) break; // serve il PUN per controllare l'etichetta del bollettino
  const r = await gasArera(a, m, pun.F0);
  if (!r) { if (giorniDallaFine(a, m) > 12) avvisi.push(`Gas di ${MESI[m - 1]} ${a}: nessun bollettino ARERA valido`); break; }
  ind.psv.mesi[ym(a, m)] = r.psv;
  ind.psv.fonte_mesi = { ...(ind.psv.fonte_mesi || {}), [ym(a, m)]: `IG Index GME ${r.ig} €/MWh, media di ${MESI[m - 1]} ${a} (Bollettino ARERA ${r.data})` };
  fatti.push(`Gas ${ym(a, m)}: IG Index ${r.ig} €/MWh = ${r.psv} €/Smc (${r.url})`);
}

// ---------------------------------------------------------------- scenario per i mesi futuri del gas
// TTF più recente + differenziale PSV-TTF di 2 €/MWh. Si aggiorna se cambia di oltre il 3%.
for (let i = 0; i < 8; i++) {
  const b = await bollettino(new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - i));
  if (!b?.ttf || !(b.ttf > 5 && b.ttf < 500)) continue;
  const met = ind.metodo_simulazione, nuovo = Math.round(aSmc(b.ttf + 2) * 1000) / 1000;
  if (Math.abs(nuovo - met.psv_centrale) / met.psv_centrale > 0.03) {
    fatti.push(`Gas mesi futuri: ${met.psv_centrale} → ${nuovo} €/Smc (TTF ${b.ttf} del bollettino ${b.data})`);
    met.psv_centrale = nuovo;
    met.psv = `Scenario centrale: ${String(nuovo).replace(".", ",")} €/Smc = TTF ${String(b.ttf).replace(".", ",")} €/MWh (Bollettino ARERA del ${b.data.split("-").reverse().join("/")}) + differenziale PSV-TTF ~2 €/MWh, convertito con 0,010583 MWh/Smc. Aggiornato in automatico.`;
  }
  break;
}

if (fatti.length) {
  ind.pun.fonte = "GME, PDF mensile «Prezzo medio di acquisto per fasce orarie» (aggiornamento automatico); F0 e F23 pesati sulle ore di fascia";
  ind.psv.fonte = "Fino a settembre 2026: medie mensili PSV (energiachiara.it). Dopo: media mensile IG Index GME (indice ufficiale del gas italiano) dal Bollettino di vigilanza ARERA, aggiornamento automatico; di norma differisce dal PSV di circa l'1%";
  const iso = oggi.toISOString().slice(0, 10);
  d.aggiornato_al = iso > d.aggiornato_al ? iso : d.aggiornato_al;
  ind.aggiornato_al = iso;
  writeFileSync(FILE, JSON.stringify(d, null, 2) + "\n");
}

const rapporto = [
  `## Aggiornamento indici ${oggi.toISOString().slice(0, 10)}`,
  ...(fatti.length ? fatti.map((x) => `- ${x}`) : ["- Nessun valore nuovo pubblicato."]),
  ...(avvisi.length ? ["", "### Da controllare", ...avvisi.map((x) => `- ${x}`)] : []),
].join("\n");
console.log(rapporto);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, rapporto + "\n");
writeFileSync("avvisi.txt", avvisi.filter((x) => !x.includes("scartato")).join("\n"));
