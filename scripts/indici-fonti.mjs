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
  const f = {};
  for (const k of ["F1", "F2", "F3"]) {
    const m = new RegExp(`${k}:.{0,60}?\\((\\d+)\\s*ore\\)\\s*([\\d.]*\\d,\\d+)`).exec(t);
    if (!m) throw new Error(`fascia ${k} non trovata`);
    f[k] = { ore: +m[1], prezzo: num(m[2]) }; // €/MWh
  }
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

/** Numeri di una riga del bollettino (es. «PUN index GME(1) 270,9 293,9 230,8 115,9»). */
function riga(t, etichetta) {
  const m = new RegExp(`${etichetta}\\s*\\(\\d\\)\\s*((?:-?[\\d.]*\\d,\\d\\s*)+)`, "i").exec(t);
  return m ? m[1].trim().split(/\s+/).map(num) : [];
}

/**
 * Testo del bollettino ARERA → { mese: {anno, mese} | null, pun, ig, ttf } (€/MWh).
 * Le colonne sono: [weekend], giorni recenti..., media del mese (6), anno precedente (6).
 */
export function leggiBollettino(testo) {
  const t = testo.replace(/\s+/g, " ");
  const mm = new RegExp(`(${MESI.join("|")})\\s+(\\d{4})\\s*\\(6\\)`, "i").exec(t);
  const mese = mm ? { anno: +mm[2], mese: MESI.findIndex((x) => x.toLowerCase() === mm[1].toLowerCase()) + 1 } : null;
  const pun = riga(t, "PUN index GME"), ig = riga(t, "IG Index GME"), ttf = riga(t, "Prezzo TTF");
  return {
    mese,
    pun: pun.length >= 3 ? pun.at(-2) : null,
    ig: ig.length >= 3 ? ig.at(-2) : null,
    igUltimo: ig.length ? ig[0] : null,
    ttf: ttf.length ? ttf[0] : null,
  };
}

export const aSmc = (eurMwh) => r6(eurMwh * MWH_PER_SMC);
