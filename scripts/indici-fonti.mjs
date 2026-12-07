// Lettura delle fonti ufficiali per gli indici mensili (funzioni pure, testate in test/indici.test.js).
// - PUN per fascia: PDF mensile GME «Prezzo medio di acquisto per fasce orarie».
// - Gas: Bollettino di vigilanza energetica ARERA (PDF giornaliero), media mensile IG Index GME e TTF.

export const MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
export const MWH_PER_SMC = 0.010583; // potere calorifico convenzionale, come nel resto dell'app
const num = (s) => parseFloat(String(s).replace(/\./g, "").replace(",", "."));
const r6 = (x) => Math.round(x * 1e6) / 1e6;

/** Testo del PDF GME per fasce → { F0, F1, F2, F3, F23 } in €/kWh, con le ore di ogni fascia. */
export function leggiFasce(testo, anno, mese) {
  const t = testo.replace(/\s+/g, " ");
  if (!new RegExp(`${MESI[mese - 1]}\\s+${anno}`, "i").test(t)) throw new Error(`il PDF non è di ${MESI[mese - 1]} ${anno}`);
  // Le tre coppie «(ore) prezzo» compaiono nell'ordine F1, F2, F3 (pdf.js mette le etichette prima o accanto ai valori)
  const et = ["F1", "F2", "F3"].map((k) => t.search(new RegExp(`${k}\\s*:`)));
  if (et.some((i) => i < 0) || !(et[0] < et[1] && et[1] < et[2])) throw new Error("etichette F1/F2/F3 non trovate");
  const coppie = [...t.matchAll(/\((\d+)\s*ore\)\s*([\d.]*\d,\d+)/g)];
  if (coppie.length !== 3) throw new Error(`attese 3 fasce, trovate ${coppie.length}`);
  const f = {};
  ["F1", "F2", "F3"].forEach((k, i) => { f[k] = { ore: +coppie[i][1], prezzo: num(coppie[i][2]) }; }); // €/MWh
  const ore = f.F1.ore + f.F2.ore + f.F3.ore;
  const giorni = new Date(anno, mese, 0).getDate();
  if (Math.abs(ore - giorni * 24) > 1) throw new Error(`ore totali ${ore} invece di ${giorni * 24}`);
  for (const k in f) if (!(f[k].prezzo > 10 && f[k].prezzo < 1500)) throw new Error(`prezzo ${k} non plausibile: ${f[k].prezzo}`);
  const media = (ks) => ks.reduce((s, k) => s + f[k].ore * f[k].prezzo, 0) / ks.reduce((s, k) => s + f[k].ore, 0) / 1000;
  return {
    F0: r6(media(["F1", "F2", "F3"])), F1: r6(f.F1.prezzo / 1000), F2: r6(f.F2.prezzo / 1000),
    F3: r6(f.F3.prezzo / 1000), F23: r6(media(["F2", "F3"])),
  };
}

/** Numeri di una riga del bollettino (es. «PUN index GME(1) 270,9 293,9 230,8 115,9»).
 *  pdf.js a volte spezza i numeri («8 5 , 8»): in quel caso i valori sono separati da 2+ spazi. */
function riga(testo, etichetta) {
  const m = new RegExp(`${etichetta}\\s*\\(\\d\\)[ \\t]*([\\d,. \\t]*)`, "i").exec(testo);
  if (!m) return [];
  const s = m[1].trim();
  if (!s) return [];
  const pezzi = / {2,}|\t/.test(s) ? s.split(/(?: {2,}|\t)+/) : s.split(/\s+/);
  return pezzi.map((x) => x.replace(/\s/g, "")).filter((x) => /^-?[\d.]*\d,\d+$/.test(x)).map(num);
}

/**
 * Testo del bollettino ARERA → { mese: {anno, mese} | null, pun, ig, ttf } (€/MWh).
 * Le colonne sono: [weekend], giorni recenti..., media del mese (6), anno precedente (6).
 */
export function leggiBollettino(testo) {
  const t = testo.replace(/\r/g, "");
  const mm = new RegExp(`(${MESI.join("|")})\\s+(\\d\\s?\\d\\s?\\d\\s?\\d)\\s*\\(6\\)`, "i").exec(t);
  const mese = mm ? { anno: +mm[2].replace(/\s/g, ""), mese: MESI.findIndex((x) => x.toLowerCase() === mm[1].toLowerCase()) + 1 } : null;
  const pun = riga(t, "PUN index GME"), ig = riga(t, "IG Index GME"), ttf = riga(t, "Prezzo TTF");
  return {
    mese,
    pun: pun.length >= 3 ? pun.at(-2) : null,
    ig: ig.length >= 3 ? ig.at(-2) : null,
    igUltimo: ig.length ? ig[0] : null,
    ttf: ttf.length ? ttf[0] : null,
  };
}

/**
 * Testo del PDF GME «Dati di sintesi gas mensile» → { prezzo: media MGP-GAS negoziazione continua (€/MWh),
 * forward: { "AAAA-MM": prezzo di controllo MT-GAS (€/MWh) } } per i mesi futuri (prodotti mensili, poi trimestrali).
 */
export function leggiGasGme(testo, anno, mese) {
  const t = testo.replace(/\s+/g, " ");
  if (!new RegExp(`${MESI[mese - 1]}\\s+${anno}`, "i").test(t)) throw new Error(`il PDF non è di ${MESI[mese - 1]} ${anno}`);
  const m = /Prodotto WE\s+Negoziazione\s+continua\s+([\d.]*\d,\d+)/i.exec(t);
  if (!m) throw new Error("prezzo MGP-GAS non trovato");
  const prezzo = num(m[1]);
  if (!(prezzo > 5 && prezzo < 500)) throw new Error(`prezzo gas non plausibile: ${prezzo}`);
  const forward = {}, trim = {};
  for (const x of t.matchAll(/\b(M|Q)-(\d{4})-(\d{2})\s+\S+\s+\S+\s+([\d.]*\d,\d+)/g)) {
    const v = num(x[4]);
    if (!(v > 5 && v < 500)) continue;
    if (x[1] === "M") forward[`${x[2]}-${x[3]}`] = v;
    else for (let i = 0; i < 3; i++) trim[`${x[2]}-${String((+x[3] - 1) * 3 + i + 1).padStart(2, "0")}`] = v;
  }
  for (const [k, v] of Object.entries(trim)) if (!(k in forward)) forward[k] = v;
  return { prezzo, forward: Object.fromEntries(Object.entries(forward).sort()) };
}

export const aSmc = (eurMwh) => r6(eurMwh * MWH_PER_SMC);
