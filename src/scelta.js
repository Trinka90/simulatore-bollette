// Dati per la schermata principale: costo dal secondo anno e conteggio delle offerte confrontate.
import { simulaOfferta, totaleMesi, tempiSconto, eVariabile } from "./bolletta.js";

const mesiNelNome = (n) => { const m = /(?:per|sconto|bonus)\s+(\d{1,2})\s*me(?:si|\b)/i.exec(n || ""); return m ? Number(m[1]) : null; };

/** L'offerta com'è dal 13° mese: senza sconti d'ingresso né prezzi promozionali finiti, con gli sconti del secondo anno. */
export function offertaSecondoAnno(off) {
  const sc = [];
  for (const s of off.sc || []) {
    if (s.val === "03") { sc.push({ ...s, val: "01", n: s.n.replace(/\d+\s*°?\s*mes[ei]/i, "").trim() || "Sconto", d: "" }); continue; }
    if (s.dur > 12) { sc.push({ ...s, dur: s.dur - 12 }); continue; }
    const durata = mesiNelNome(s.n);
    if (s.dur || s.val === "02" || s.mese || (durata && durata <= 12)) continue;
    // quello che è una tantum non si ripete
    const p = s.p.filter((x) => tempiSconto(s, x, off)?.modo !== "rate");
    if (p.length) sc.push({ ...s, p });
  }
  const comp = off.comp.map((c) => {
    const dopo = c.p.filter((p) => !p.dur || p.dur > 12).map((p) => (p.dur ? { ...p, dur: p.dur - 12 } : p)).filter((p) => p.u !== "05");
    // se il venditore dichiara solo il prezzo promozionale, quello dopo non si conosce: tengo l'ultimo noto
    return { ...c, p: dopo.length ? dopo : c.p.filter((p) => p.u !== "05").map(({ dur, ...p }) => p) };
  });
  return { ...off, sc, comp };
}

/**
 * Quanto cambia la spesa quando finiscono sconti e promozioni iniziali, a parità di consumi e mercato.
 * {totale, aumento, bloccato}: bloccato = il prezzo dichiarato vale anche nel secondo anno.
 */
export function secondoAnno(off, u, ctx, totalePrimo) {
  const totale = totaleMesi(simulaOfferta(offertaSecondoAnno(off), u, ctx));
  const durata = off.durata ?? off.durataMesi ?? null;
  return { totale, aumento: totale - totalePrimo, bloccato: !eVariabile(off) && durata >= 24 };
}
