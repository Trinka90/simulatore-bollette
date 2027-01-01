/* Dal prezzo pubblicato alla bolletta: la spesa di 12 mesi divisa per parti, che sommate danno il totale al centesimo. */
import { eVariabile } from "./bolletta.js";

const cent = (x) => Math.round(x * 100) / 100 + 0;

/** @param mesi le bollette simulate (simulaOfferta) dell'offerta `off` */
export function scomponi(off, mesi) {
  const luce = off.forn === "LUCE", p = { indice: 0, energia: 0, perdite: 0, fissa: 0, disp: 0, sconto: 0, rete: 0, oneri: 0, accise: 0, iva: 0, canone: 0, credito: 0 };
  let consumo = 0;
  for (const m of mesi) {
    consumo += m.consumo;
    const k = 1 + (m.risultato.perdite || 0);
    for (const v of m.risultato.voci) {
      if (v.gruppo === "vendita") {
        const parte = v.parte || (/^(kWh|Smc)$/.test(v.unita) ? "energia" : "fissa");
        // le perdite sono una voce a parte solo quando si aggiungono al prezzo pubblicato
        if (luce && (parte === "indice" || /% perdite\)$/.test(v.descrizione))) { p[parte] += v.importo / k; p.perdite += v.importo - v.importo / k; }
        else p[parte] += v.importo;
      } else if (v.gruppo === "imposte") p.accise += v.importo;
      else if (v.gruppo === "altro") p[v.descrizione === "Canone RAI" ? "canone" : /^Sconto/.test(v.descrizione) ? "sconto" : "credito"] += v.importo;
      else p[v.gruppo] += v.importo;
    }
  }
  const mie = p.indice + p.energia + p.perdite + p.fissa + p.disp + p.sconto;
  const fisse = p.rete + p.oneri + p.accise;
  const totale = mie + fisse + p.iva + p.credito;
  const un = (x) => (consumo ? x / consumo : null);
  const righe = [];
  const riga = (chiave, nome, v, nota = "", sempre = false) => { if (sempre || Math.abs(v) > 0.004) righe.push({ chiave, nome, anno: cent(v), unit: un(v), nota }); };
  const variabile = eVariabile(off);
  if (variabile) {
    riga("indice", luce ? "Prezzo all'ingrosso (PUN)" : "Prezzo all'ingrosso (PSV)", p.indice, "previsione, cambia ogni mese");
    riga("energia", "Ricarico del venditore", p.energia, "lo spread pubblicato");
  } else riga("energia", luce ? "Prezzo della luce" : "Prezzo del gas", p.energia, luce && p.perdite < 0.005 ? `perdite di rete già comprese: circa ${((un(p.energia) || 0) / 11).toFixed(4).replace(".", ",")} €/kWh` : "come pubblicato", true);
  riga("perdite", "Perdite di rete (+10%)", p.perdite);
  riga("disp", luce ? "Dispacciamento" : "Altre voci di vendita regolate", p.disp);
  riga("fissa", "Quota fissa del venditore", p.fissa);
  riga("sconto", "Sconti", p.sconto);
  const nVend = righe.length;
  riga("rete", luce ? "Trasporto e contatore" : "Trasporto, distribuzione e contatore", p.rete);
  riga("oneri", "Oneri di sistema", p.oneri, p.oneri < 0 ? "sotto zero: oggi sono un rimborso" : "");
  riga("accise", luce ? "Accisa" : "Accisa e addizionale regionale", p.accise);
  riga("iva", "IVA", p.iva);
  riga("credito", "Credito che avanza", p.credito, "sconto non ancora usato");
  return { righe, nVend, consumo, parti: p, venditore: cent(mie), totale: cent(totale), canone: cent(p.canone), effettivo: un(totale),
    nudo: un(p.indice + p.energia), fissaMese: p.fissa / Math.max(1, mesi.length) };
}
