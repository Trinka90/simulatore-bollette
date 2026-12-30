// Controllo di una bolletta: i prezzi fatturati corrispondono a quelli del contratto?
// Confronta solo ciò che dipende dal venditore; rete, oneri e imposte sono uguali per tutti.
import { eVariabile, FASCIA, tempiSconto } from "./bolletta.js";

const n = (v, d = 4) => v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: d });

/**
 * det: analizzaDettaglio(); off: offerta del contratto (catalogo o CTE).
 * Restituisce {esito: "ok"|"diverso"|"parziale", voci: [{nome, contratto, bolletta, unita, ok, euro}], note} oppure null se non c'è nulla da confrontare.
 */
export function controllaBolletta(det, off) {
  if (!det?.offerta || !off || off.forn !== det.forn) return null;
  const luce = off.forn === "LUCE", cod = luce ? "03" : "04", un = luce ? "€/kWh" : "€/Smc";
  const voci = [], note = [], o = det.offerta;
  const comp = (off.comp || []).filter((c) => !(c.opz && c.m === "06"));

  // prezzo dell'energia (solo prezzo fisso, senza promozioni a tempo o scaglioni)
  const prezzi = comp.flatMap((c) => c.p).filter((p) => p.u === cod);
  const semplice = prezzi.every((p) => !p.dur && !p.fino && !p.mese && p.da == null && !p.a);
  if (eVariabile(off)) note.push("Il prezzo è variabile: controllo solo la quota fissa.");
  else if (!semplice) note.push("Il prezzo cambia nel tempo o con i consumi: controllo solo la quota fissa.");
  else {
    const mono = (off.fasce || "01") === "01";
    for (const [f, fatturato] of Object.entries(o.prezzi)) {
      if (!(fatturato > 0)) continue;
      let atteso = 0, trovato = false;
      for (const c of comp) {
        const ps = c.p.filter((p) => p.u === cod);
        const p = ps.find((x) => mono || !x.f || FASCIA[x.f] === f);
        if (p) { atteso += p.pr; trovato = true; }
      }
      if (!trovato || (f === "F0" && !mono)) continue;
      if (luce && off.perditeIncluse === false) atteso *= 1.1;
      const pagato = fatturato * (luce && o.perditeSeparate ? 1.1 : 1) + (o.extraKwh || 0) + (o.scontoPerditeKwh || 0);
      const diff = pagato - atteso;
      voci.push({ nome: `Prezzo energia${f === "F0" ? "" : " " + f}`, contratto: atteso, bolletta: pagato, unita: un, ok: diff <= Math.max(0.0005, atteso * 0.01), euro: mono ? diff * det.consumo : null });
    }
  }
  // quota fissa del venditore
  const quota = comp.flatMap((c) => c.p).filter((p) => p.u === "01" && !p.dur && !p.fino).reduce((a, p) => a + p.pr, 0) / 12;
  if (o.quotaVenditaMese != null && quota > 0) {
    const diff = o.quotaVenditaMese - quota;
    voci.push({ nome: "Quota fissa", contratto: quota, bolletta: o.quotaVenditaMese, unita: "€/mese", ok: diff <= Math.max(0.05, quota * 0.01), euro: diff * Math.max(1, det.mesi) });
  }
  if (!voci.length) return null;
  // sconti distribuiti su tutte le bollette, senza condizioni
  const attesi = (off.sc || []).filter((s) => (s.cond || "00") === "00" && s.val !== "03" && s.p.some((p) => tempiSconto(s, p, off)?.modo === "spalmato"));
  if (attesi.length && !det.righe.some((r) => /scont|bonus|promo/i.test(r.descr))) note.push(`Il contratto prevede «${attesi[0].n}», ma non lo trovo tra le righe della bolletta: controlla che ci sia.`);
  const diversi = voci.some((v) => !v.ok);
  return { esito: diversi ? "diverso" : note.length ? "parziale" : "ok", voci: voci.map((v) => ({ ...v, testo: `${n(v.bolletta)} invece di ${n(v.contratto)} ${v.unita}` })), note };
}
