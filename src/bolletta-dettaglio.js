// Lettura del «dettaglio importi» di una bolletta (elementi di dettaglio, obbligatori per legge):
// ogni riga con descrizione, periodo, unità di misura, prezzo unitario, quantità e totale.
// Da qui si ricava cosa si paga voce per voce e i prezzi veri dell'offerta, anche senza CTE.
import { num } from "./bolletta-pdf.js";

const SEZ = [
  ["vendita", /spesa per (?:la vendita di|la materia) (?:energia|gas)|spesa per l['’]energia|materia (?:energia|gas naturale)/i],
  ["rete", /spesa per (?:la tariffa per l['’]uso della rete|il trasporto)/i],
  ["oneri", /spesa per (?:gli )?oneri (?:generali )?di sistema/i],
  ["imposte", /imposte e iva|^imposte/i],
];
const UNITA = String.raw`€\s*\/\s*kWh|€\s*\/\s*S?mc|€\s*\/\s*(?:cliente|POD|PDR|PdR|punto[^/]{0,20})\s*\/\s*(?:mese|anno|giorno)|€\s*\/\s*kW(?:\s+di\s+potenza\s+impegnata)?\s*\/\s*(?:mese|anno)|€\s*\/\s*kW|€`;
const RIGA = new RegExp(String.raw`(?:\b(?:V\d{1,2}|VF|N\d|E\d{1,2}|IV\d{1,2})\s+)(?:dal\s+(\d{2}\/\d{2}\/\d{2,4})\s+al\s+(\d{2}\/\d{2}\/\d{2,4})\s+)?(${UNITA})\s+(?:(-?[\d.]*\d(?:,\d+)?)\s+)?(?:(mesi\s*\d+|kW\s*[\d,]+\s*mesi\s*\d+|giorni\s*\d+|-?[\d.]*\d(?:,\d+)?)\s+)?(-?[\d.]*\d,\d{2})(?=\s|$)`, "gi");

const RIGA_COL = /^(?:DAL (\d{2}\/\d{2}\/\d{4}) AL (\d{2}\/\d{2}\/\d{4}) )?(€\/(?:pdp\/(?:mese|anno|giorno)|kW\/(?:mese|anno)|kWh|S?mc)) (-?\d+,\d+) (\d[\d.,]*(?: ?\/ ?\d+)?) (-?[\d.]*\d,\d{2})(?: [A-Z0-9]{1,4})?(?: DAL (\d{2}\/\d{2}\/\d{4}) AL (\d{2}\/\d{2}\/\d{4}))?$/i;

const data = (s) => { if (!s) return null; const [g, m, a] = s.split("/"); return `${a.length === 2 ? "20" + a : a}-${m}-${g}`; };
const unita = (u) => u.replace(/\s+/g, " ").replace(/€ ?\/ ?/g, "€/").replace(/ ?\/ ?/g, "/").replace(/kW di potenza impegnata/, "kW").replace(/(?:cliente|POD|PDR|PdR)\//i, "").trim();

/** Righe del dettaglio importi (lavora per righe di testo, unendo le righe spezzate). */
export function righeDettaglio(testo) {
  const grezze = String(testo).replace(/\u00a0/g, " ").replace(/([A-Za-z])\s+([àèéìòù])(?=\s)/g, "$1$2").split(/\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  // una riga che comincia in minuscolo (o con «impegnata/») continua la precedente
  const linee = [];
  for (const l of grezze) { if (linee.length && /^[a-zà-ù(]/.test(l) && !/^tipo prezzo prezzo/i.test(l)) linee[linee.length - 1] += " " + l; else linee.push(l); }
  const RE = new RegExp("^(.*?)\\s*" + RIGA.source.replace(/^\(\?:\\b/, "(?:\\b") + "\\s*$", "i");
  const righe = [];
  let sezione = null, gruppo = null, dal = null, al = null, voce = "";
  for (const l of linee) {
    // formato a colonne (Plenitude): intestazione «tipo prezzo prezzo kWh € regime iva» con il nome della voce prima o dopo
    const testa = /^(.*?)\s*tipo prezzo prezzo (?:quantità|kWh|S?mc|kW\s?\/\s?quantità) € regime iva\s*(.*)$/i.exec(l);
    if (testa) { voce = (testa[1] || testa[2]).trim(); continue; }
    const col = RIGA_COL.exec(l);
    if (col && voce) {
      const [, d0, d9, u, p, q, tot, d1, d2] = col;
      dal = data(d0 || d1); al = data(d9 || d2);
      const kw = /^(\d+(?:,\d+)?)\s*\/\s*(\d+)$/.exec(q);
      righe.push({ sezione, gruppo: null, descr: voce, dal, al, unita: unita(u.replace(/pdp\//i, "")), prezzo: num(p), quantita: kw ? `kW ${kw[1]} mesi ${kw[2]}` : num(q), totale: num(tot) });
      continue;
    }
    if (/^totale imposte$/i.test(l)) { sezione = "imposte"; continue; }
    const m = RE.exec(l);
    if (!m) {
      for (const [k, re] of SEZ) if (re.test(l) && !/^totale/i.test(l)) { sezione = k; gruppo = null; }
      if (!/^(?:totale|descrizione|quota (?:fissa|consumi|potenza|energia)$|pagina|bolletta sintetica)/i.test(l) && !/[\d.]*\d,\d{2}\s*$/.test(l) && l.length < 120 && !/S\.p\.A|Capitale Sociale|P\.\s?IVA|P\.I\.|Codice Fiscale|Sede Legale/i.test(l) && !SEZ.some(([, re]) => re.test(l))) gruppo = l;
      continue;
    }
    const [, descr, d1, d2, u, p, q, tot] = m;
    if (d1) { dal = data(d1); al = data(d2); }
    const qta = q ? (/mesi|kW|giorni/i.test(q) ? q.replace(/\s+/g, " ") : num(q)) : null;
    righe.push({ sezione, gruppo, descr: descr.trim(), dal, al, unita: unita(u), prezzo: p != null ? num(p) : null, quantita: qta, totale: num(tot) });
  }
  return righe;
}

const DISPBT = /DISPbt|dispacciamento \(parte fissa\)/i;
/** Fisso o variabile secondo il box dell'offerta, se lo dice. */
const tipoDichiarato = (t) => { const m = /tipologia\s+(?:di\s+)?offerta\s*:?\s*(?:a\s+)?prezzo\s+(fisso|variabile)/i.exec(t); return m ? `${m[1].toLowerCase()}, come dichiarato in bolletta` : null; };

/**
 * «Scontrino dell'energia» + «Box dell'offerta»: bastano per sapere cosa si paga e ricostruire l'offerta
 * quando la bolletta non riporta gli elementi di dettaglio. Stesso formato di analizzaDettaglio.
 */
export function analizzaScontrino(testo, { forn, periodo, consumo } = {}) {
  const t = String(testo).replace(/campo\s+vuoto/gi, " ").replace(/\s+/g, " ").replace(/\s*\/\s*/g, "/");
  const box = t.search(/box\s+dell['’]\s*offerta\s+(?:spesa|caratteristiche|nome|codice)/i);
  const ini = t.slice(0, box < 0 ? undefined : box).search(/scontrino\s+dell['’]\s*energia(?!\s+nella)/i);
  if (ini < 0 || !forn || !(consumo > 0)) return null;
  const s = t.slice(ini, box < 0 ? ini + 2500 : box), offBox = box < 0 ? "" : t.slice(box, box + 2500);
  const luce = forn === "LUCE", U = luce ? "€/kWh" : "€/Smc";
  const euro = (x) => { const m = /(-?[\d.]*\d,\d{2})\s*€(?!\/)/.exec(x); return m ? num(m[1]) : null; };
  const righe = [], base = { gruppo: null, dal: periodo?.dal || null, al: periodo?.al || null };
  for (const p of s.split(/(?=di\s+cui\s+spesa\s+per)/i).slice(1)) {
    const x = p.split(/\s(?=quota\s|accise\s|totale\s)/i)[0], m = /(-?\d+,\d{4,})\s*(€\/(?:kWh|S?mc|mese|giorno|kW\/mese))/i.exec(x), tot = euro(x);
    if (!m || tot == null) continue;
    const vend = /spesa\s+per\s+la\s+vendita/i.test(x), u = m[2].replace(/€\/mc/i, "€/Smc");
    righe.push({ ...base, sezione: vend ? "vendita" : "rete", descr: `${vend ? "Vendita" : "Rete e oneri"}: ${u === U ? "quota consumi" : /kW\/mese/.test(u) ? "quota potenza" : "quota fissa"}`, unita: u, prezzo: num(m[1]), quantita: u === U ? consumo : null, totale: tot });
  }
  const cons = righe.find((r) => r.sezione === "vendita" && r.unita === U), fissa = righe.find((r) => r.sezione === "vendita" && /mese|giorno/.test(r.unita));
  if (!cons) return null;
  const mesi = periodo?.dal && periodo?.al ? Math.max(1, Math.round((Date.parse(periodo.al) - Date.parse(periodo.dal)) / 864e5 / 30.4)) : 1;
  const somma = (k) => { const r = righe.filter((x) => x.sezione === k); return r.length ? Math.round(r.reduce((a, x) => a + x.totale, 0) * 100) / 100 : null; };
  const voce = (re) => { const m = new RegExp(re.source + String.raw`[^€]{0,20}?(-?[\d.]*\d,\d{2})\s*€`, "i").exec(t); return m ? num(m[1]) : null; };
  const reteOneri = somma("rete"), oneri = voce(/spesa per (?:gli )?oneri di sistema\s+\d+%/), bolletta = voce(/totale bolletta/);
  const totali = { vendita: somma("vendita"), rete: oneri != null && reteOneri != null ? Math.round((reteOneri - oneri) * 100) / 100 : reteOneri, oneri, imposte: voce(/accise e iva/), bolletta, daPagare: voce(/totale da pagare/) };
  // prezzi del contratto dalla formula del box: «MONO Prezzo Luce = 0,128546 CDispD (Dispacciamento) = 0,017070»
  const prezzi = {};
  for (const m of offBox.matchAll(/\b(MONO|F1|F2|F3|F23)\s+prezzo\s+[^=]{2,25}=\s*(\d+,\d+)/gi)) prezzi[/mono/i.test(m[1]) ? "F0" : m[1].toUpperCase()] = num(m[2]);
  const cd = /CDispD[^=]{0,25}=\s*(\d+,\d+)/i.exec(offBox), pl = /PCS\s+localit[àa]\s*=\s*(\d+,\d+)/i.exec(offBox), ps = /PCS\s+standard\s*=\s*(\d+,\d+)/i.exec(offBox);
  const tuttoCompreso = !Object.keys(prezzi).length;
  if (tuttoCompreso) prezzi.F0 = cons.totale / consumo;
  // nella quota fissa di vendita della luce è compresa la componente DISPbt fissata da ARERA (0,09225 €/mese)
  const dispbt = luce && fissa ? 0.09225 : null;
  const canone = voce(/canone (?:di abbonamento|rai|tv)/) || 0;
  return {
    forn, righe, totali, canone, iva: null, periodo: periodo || null, mesi, consumo, daScontrino: true,
    offerta: { prezzi, perditeSeparate: false, quotaVenditaMese: fissa ? Math.round((fissa.totale / mesi - (dispbt || 0)) * 100) / 100 : null, dispbtMese: dispbt,
      cdispd: cd ? num(cd[1]) : null, extra: [], extraKwh: 0, scontoPerditeKwh: 0, tuttoCompreso, pcs: pl && ps ? num(pl[1]) / num(ps[1]) : null },
    tipoPrezzo: tipoDichiarato(t) || "non dichiarato nello scontrino: non si capisce se è fisso o variabile",
    prezzoMedio: bolletta != null ? bolletta / consumo : null,
    fissiMese: righe.filter((r) => r.unita !== U).reduce((a, r) => a + r.totale, 0) / mesi,
  };
}

/**
 * Analisi del dettaglio: cosa si paga, prezzi dell'offerta ricostruiti, tipo di prezzo.
 * Ritorna null se nel testo non ci sono righe di dettaglio.
 */
export function analizzaDettaglio(testo) {
  const righe = righeDettaglio(testo);
  if (righe.length < 3) return null;
  const t = String(testo).replace(/\s+/g, " ");
  const tot = (re) => { const m = new RegExp("(?:" + re.source + ")" + String.raw`\s+(-?[\d.]*\d,\d{2})`, "i").exec(t); return m ? num(m[1]) : null; };
  const totali = {
    vendita: tot(/Totale spesa per (?:l['’]energia|la vendita[^0-9]*|la materia[^0-9]*)/), rete: tot(/Totale spesa per il trasporto[^0-9]*/), oneri: tot(/Totale spesa oneri di sistema|Totale spesa per gli oneri[^0-9]*/),
    imposte: tot(/Totale imposte e IVA/), bolletta: tot(/Totale Bolletta/), daPagare: tot(/Totale da pagare/),
  };
  // totali non scritti per esteso: somma delle righe
  for (const k of ["vendita", "rete", "oneri"]) if (totali[k] == null && righe.some((r) => r.sezione === k)) totali[k] = Math.round(righe.filter((r) => r.sezione === k).reduce((a, r) => a + r.totale, 0) * 100) / 100;
  if (totali.imposte == null && totali.bolletta != null && totali.vendita != null) totali.imposte = Math.round((totali.bolletta - totali.vendita - (totali.rete || 0) - (totali.oneri || 0)) * 100) / 100;
  const canone = righe.filter((r) => /canone di abbonamento|canone rai|televisione/i.test(r.descr)).reduce((a, r) => a + r.totale, 0);
  const iva = /IVA\s+(\d+)%\s+su imponibile di euro\s+([\d.]*\d,\d{2})/i.exec(t);
  const luce = righe.some((r) => /kWh/.test(r.unita)), gas = righe.some((r) => /Smc|mc/.test(r.unita));
  const U = luce ? "€/kWh" : "€/Smc";
  const vend = righe.filter((r) => r.sezione === "vendita");
  const energia = vend.filter((r) => r.unita === U && /^(?:energia|corrispettivo (?:energia|gas|luce)|prezzo luce|materia prima|gas naturale|componente (?:energia|materia)|prezzo (?:energia|gas))/i.test(r.descr) && !/perdite|dispacciamento|sbilanciamento/i.test(r.descr));
  const perdite = vend.filter((r) => /perdite/i.test(r.descr) && !/sconto/i.test(r.descr));
  const scontoPerdite = vend.filter((r) => /sconto/i.test(r.descr) && /perdite/i.test(r.descr));
  const consumo = energia.reduce((a, r) => a + (typeof r.quantita === "number" ? r.quantita : 0), 0);
  const fascia = (r) => /\bF1\b/.test(r.descr) ? "F1" : /\bF2\b/.test(r.descr) ? "F2" : /\bF3\b/.test(r.descr) ? "F3" : /F23|F2\s*\+\s*F3/i.test(r.descr) ? "F23" : "F0";
  const prezzi = {};
  for (const r of energia) (prezzi[fascia(r)] ||= new Set()).add(r.prezzo);
  const prezzoStabile = Object.values(prezzi).every((s) => s.size === 1);
  const mesi = new Set(energia.map((r) => (r.dal || "").slice(0, 7)).filter(Boolean));
  const quotaVendita = vend.filter((r) => /€\/mese|€\/anno|€\/giorno/.test(r.unita) && /commercializzazione|quota fissa|corrispettivo fisso|PCV|QVD/i.test(r.descr) && !DISPBT.test(r.descr));
  const dispbt = vend.filter((r) => DISPBT.test(r.descr) && /mese/.test(r.unita));
  const cdispd = vend.filter((r) => /CDispD|dispacciamento/i.test(r.descr) && r.unita === U && !DISPBT.test(r.descr));
  const extraVend = vend.filter((r) => r.unita === U && !energia.includes(r) && !perdite.includes(r) && !scontoPerdite.includes(r) && !cdispd.includes(r));
  const media = (rr, k = "prezzo") => (rr.length ? rr.reduce((a, r) => a + (r[k] || 0), 0) / rr.length : null);
  const giorni = (() => { const d = righe.filter((r) => r.dal && r.sezione !== "imposte"); if (!d.length) return null; const a = d.map((r) => r.dal).sort()[0], b = d.map((r) => r.al).sort().at(-1); return { dal: a, al: b }; })();
  const imponibile = (totali.vendita || 0) + (totali.rete || 0) + (totali.oneri || 0);
  const fissiMese = righe.filter((r) => /€\/(?:mese|anno|giorno)|€\/kW\//.test(r.unita) && r.sezione !== "imposte").reduce((a, r) => a + r.totale, 0) / Math.max(1, mesi.size);
  return {
    forn: luce ? "LUCE" : gas ? "GAS" : null, righe, totali, canone, iva: iva ? { aliquota: Number(iva[1]), imponibile: num(iva[2]) } : null,
    periodo: giorni, mesi: mesi.size, consumo,
    offerta: {
      prezzi: Object.fromEntries(Object.entries(prezzi).map(([f, s]) => [f, [...s].reduce((a, b) => a + b, 0) / s.size])),
      perditeSeparate: perdite.length > 0, quotaVenditaMese: quotaVendita.length ? quotaVendita.reduce((a, r) => a + r.totale, 0) / Math.max(1, mesi.size) : null,
      dispbtMese: media(dispbt), cdispd: media(cdispd), extra: extraVend.map((r) => ({ nome: r.descr, prezzo: r.prezzo })),
      extraKwh: extraVend.length ? extraVend.reduce((a, r) => a + r.prezzo, 0) / Math.max(1, mesi.size) : 0,
      scontoPerditeKwh: scontoPerdite.length ? 0.1 * media(scontoPerdite) : 0,
    },
    tipoPrezzo: tipoDichiarato(t) || (mesi.size >= 2 ? (prezzoStabile ? "uguale in tutti i mesi della bolletta: probabilmente prezzo fisso" : "cambia da un mese all'altro: prezzo variabile") : "un solo mese in bolletta: non si capisce se è fisso o variabile"),
    prezzoMedio: consumo ? ((totali.bolletta ?? imponibile) / consumo) : null,
    fissiMese,
  };
}

/** Offerta ricostruita dalla bolletta (formato CTE dell'app), utile quando il codice offerta non è nel catalogo ARERA. */
export function offertaDaDettaglio(d, venditore = "") {
  if (!d?.forn) return null;
  const o = d.offerta, note = [];
  // prezzo variabile: in bolletta c'è il prezzo del mese, non lo spread, e usarlo come spread lo conterebbe due volte
  if (/variabile/.test(d.tipoPrezzo)) return null;
  const quota = (o.quotaVenditaMese ?? 0) * 12;
  if (o.perditeSeparate) note.push("In bolletta le perdite di rete (+10%) sono fatturate a parte al prezzo dell'energia.");
  if (o.extra.length) note.push(`Corrispettivi del venditore in più: ${[...new Set(o.extra.map((x) => x.nome))].map((n) => { const v = o.extra.filter((x) => x.nome === n).map((x) => x.prezzo); return `${n} ${v.map((p) => String(p).replace(".", ",")).join(" / ")} ${d.forn === "GAS" ? "€/Smc" : "€/kWh"}`; }).join("; ")}.`);
  if (o.pcs) note.push(`Prezzo del contratto ${String(o.prezzi.F0).replace(".", ",")} €/Smc; in bolletta diventa ${String(Math.round(o.prezzi.F0 * o.pcs * 1e6) / 1e6).replace(".", ",")} perché è adeguato al potere calorifico del gas della tua zona, come per ogni fornitore.`);
  note.push(`Prezzo ${d.tipoPrezzo}.`);
  const base = { fornitura: d.forn, fornitore: venditore, nome: "Offerta attuale (dalla bolletta)", fonte: "bolletta", tipoPrezzo: /variabile/.test(d.tipoPrezzo) ? "indicizzato" : "fisso",
    quotaFissaAnnua: Math.round(quota * 100) / 100, note };
  if (d.forn === "LUCE") Object.assign(base, { prezzi: Object.keys(o.prezzi).length ? o.prezzi : { F0: null }, perdite: o.perditeSeparate ? "tutto" : "nessuna", cdispd: o.tuttoCompreso ? 0 : "arera", altriKwh: Math.round((o.extraKwh || 0) * 1e6) / 1e6 });
  else Object.assign(base, { prezzoSmc: o.prezzi.F0 ?? null, altriSmc: 0 });
  return base;
}
