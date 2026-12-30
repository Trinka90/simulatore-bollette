// Lettura di una bolletta luce o gas (PDF con testo, formato "Bolletta 2.0" ARERA).
// Ogni dato trovato è restituito con la frase da cui viene, per poterlo controllare.
import { analizzaDettaglio, analizzaScontrino } from "./bolletta-dettaglio.js";
import { normalizza } from "./cte.js";

/** Numero all'italiana: 3.175 = tremila, 1.234,56 · 12,5 · 6. */
export function num(x) {
  let s = String(x).trim().replace(/\s/g, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "");
  const v = parseFloat(s.replace(",", "."));
  return Number.isFinite(v) ? v : null;
}

const N = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)`; // 1.234,56 · 1234 · 12,5

function trova(t, re, conv = (m) => num(m[1])) {
  const m = re.exec(t);
  if (!m) return null;
  const v = conv(m);
  if (v == null || (typeof v === "number" && !Number.isFinite(v))) return null;
  const a = Math.max(0, m.index - 40), b = Math.min(t.length, m.index + m[0].length + 20);
  return { valore: v, frase: "…" + t.slice(a, b).replace(/\s+/g, " ").trim() + "…" };
}
const data = (s) => { const m = /(\d{2})[/.-](\d{2})[/.-](\d{2,4})/.exec(s); if (!m) return null; const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${m[2]}-${m[1]}`; };

/** Consumo di una fascia: numero seguito direttamente da kWh (un prezzo avrebbe "€/kWh" in mezzo). Il più alto vince. */
function fascia(t, f) {
  const re = new RegExp(String.raw`\b${f}\b[^€\n]{0,40}?${N}\s*kWh(?!\s*\/)`, "gi");
  let m, best = null;
  while ((m = re.exec(t))) {
    const v = num(m[1]);
    if (v != null && (best == null || v > best.valore)) best = { valore: v, frase: "…" + m[0].trim() + "…" };
  }
  return best;
}

/**
 * Analizza il testo di una bolletta. comuni: [{istat,nome,sigla,provincia,regione}].
 * Restituisce {tipo, campi:{nome:{valore,frase}}, avvisi}.
 */
const VENDITORI = /\b(Enel Energia|Servizio Elettrico Nazionale|Hera Comm|A2A Energia|Edison Energia|Eni Plenitude|Plenitude|Iren Mercato|Acea Energia|Sorgenia|E\.ON Energia|Engie|Illumia|Poste Energia|PostePay|Octopus Energy|NeN|Wekiwi|Iberdrola|Dolomiti Energia|Estra Energie|Axpo|Pulsee|Alperia|Duferco|Optima Italia|Enegan|Agsm Aim|Tate|Sinergas|Bluenergy|Argos|Iren)\b/i;

// la seconda lettera cambia (ES/GS nel catalogo, ma in bolletta anche EN, GN, EP…); la terza è F o V (fisso/variabile)
const RE_CODICE = /(\d{6}[EGD][A-Z][FV][A-Z0-9_]{23})/i;
/**
 * Codice offerta ARERA (32 caratteri). Nei PDF spesso è spezzato da spazi o a capo ("000123 ESVML01XX…"),
 * quindi dopo l'etichetta «codice offerta» lo cerco anche togliendo gli spazi.
 */
export function codiceOfferta(t) {
  const diretto = trova(t, /\b(\d{6}[EGD][A-Z][FV][A-Z0-9_]{23})\b/i, (m) => m[1].toUpperCase());
  if (diretto) return diretto;
  const etich = /cod(?:ice|\.)?\s*(?:dell'\s*)?offert[ae]|codice\s+(?:prodotto|commerciale)|cod\.\s*off\./gi;
  let m;
  while ((m = etich.exec(t))) {
    const dopo = t.slice(m.index + m[0].length, m.index + m[0].length + 90);
    const compatto = dopo.replace(/[\s\-–]+/g, "");
    const c = RE_CODICE.exec(compatto.replace(/^[:.\s]*(?:arera)?[:.]*/i, ""));
    if (c && c.index < 12) return { valore: c[1].toUpperCase(), frase: "…" + (m[0] + dopo).replace(/\s+/g, " ").trim().slice(0, 80) + "…" };
  }
  return null;
}

export function analizzaBolletta(testo, comuni = []) {
  const t = normalizza(testo);
  const c = {}, avvisi = [];
  const set = (k, r) => { if (r) c[k] = r; };
  const pod = trova(t, /\b(IT\d{3}E\d{7,9}[A-Z]?)\b/i, (m) => m[1].toUpperCase());
  const pdr = trova(t, /\bPDR\b[^0-9]{0,40}(\d{14})\b/i, (m) => m[1]);
  const kwh = (t.match(/kWh/gi) || []).length, smc = (t.match(/\bS?mc\b|Smc/gi) || []).length;
  const tipo = pod && !pdr ? "LUCE" : pdr && !pod ? "GAS" : kwh || smc ? (kwh >= smc ? "LUCE" : "GAS") : null;
  if (!tipo) return { tipo: null, campi: c, avvisi: ["Non trovo kWh né Smc: il PDF potrebbe essere una scansione o non essere una bolletta."] };
  const U = tipo === "LUCE" ? "kWh" : "S?mc";
  set("pod", tipo === "LUCE" ? pod : pdr);
  set("codiceOfferta", codiceOfferta(t));
  set("nomeOfferta", trova(t, /(?:nome\s+(?:dell'\s*)?offerta|denominazione\s+(?:dell'\s*)?offerta|offerta(?:\s+commerciale)?)\s*:\s*([A-Za-z0-9][^\n:;]{2,60}?)(?=\s{2,}|\s(?:codice|cod\.|valid|data|prezzo|tipo|scade)|[;\n]|$)/i, (m) => m[1].trim())
    || trova(t, /nome\s+offerta\s+([A-Za-z0-9][^\n:;]{2,60}?)\s+(?:tipologia|codice)\b/i, (m) => m[1].trim()));
  // «Consumo annuo (dal … al …) Totale consumo 2.680 kWh»: le date tra parentesi non sono il consumo
  const D = String.raw`\d{2}[/.-]\d{2}[/.-]\d{2,4}`;
  set("consumoAnnuo", trova(t, new RegExp(String.raw`consumo\s+annuo[^0-9]{0,120}?${N}\s*${U}\b`, "i"))
    || trova(t, new RegExp(String.raw`consumo\s+annuo\s*\(?\s*d[ae]l?\s+${D}\s+al?\s+${D}\s*\)?(?:(?!\bF[123]\b|€)[\s\S]){0,90}?(?<![\d.,])${N}\s*${U}\b(?!\s*\/)`, "i"))
    || trova(t, new RegExp(String.raw`in\s+un\s+anno\s+hai\s+consumato\s+${N}\s*${U}\b`, "i")));
  set("consumoPeriodo", trova(t, new RegExp(String.raw`consumo\s+(?:del|nel)\s+periodo(?:\s+di\s+fatturazione)?[^0-9]{0,30}?${N}\s*${U}\b(?!\s*\/)`, "i")) || trova(t, new RegExp(String.raw`(?:consum[oi]\s+(?:fatturat[oi]|effettiv[oi]|rilevat[oi]|stimat[oi]|del\s+periodo|totale|nel\s+periodo)|(?<!12\s+mesi\s+)(?<!\d\)\s*)totale\s+consumi?)[^0-9]{0,60}?${N}\s*${U}(?!\s*\/)`, "i")));
  const per = trova(t, /(?:periodo(?:\s+di\s+(?:fatturazione|riferimento))?|fornitura|consumi)\s*:?\s*(?:dal\s*)?(\d{2}[/.-]\d{2}[/.-]\d{2,4})\s*(?:-|–|al|a)\s*(\d{2}[/.-]\d{2}[/.-]\d{2,4})/i,
    (m) => ({ dal: data(m[1]), al: data(m[2]) }));
  if (per && per.valore.dal && per.valore.al && per.valore.al >= per.valore.dal) c.periodo = per;
  // contratto o CTE (non una bolletta): niente periodo fatturato né totale da pagare
  if (!c.periodo && /richiesta\s+di\s+fornitura|condizioni\s+tecnic\w*\s+economiche|condizioni\s+generali\s+di\s+fornitura|scheda\s+sintetica/i.test(t)
    && !/totale\s+(?:da\s+pagare|bolletta|fattura)/i.test(t)) {
    return { tipo: null, contratto: true, campi: {}, avvisi: ["È un contratto o una CTE, non una bolletta: lo leggo tra le CTE."] };
  }
  set("totale", trova(t, /totale\s+(?:da\s+pagare|bolletta|fattura|documento|importo\s+da\s+pagare)[^0-9€\n]{0,40}?(?:€|euro)?\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i));
  set("scadenzaPrezzi", trova(t, /(?:data\s+di\s+)?scadenza\s+(?:delle\s+)?condizioni\s+economiche\s*:?\s*(\d{2}[/.-]\d{2}[/.-]\d{4})/i, (m) => data(m[1])));
  const t12 = t.replace(/ultim([io])\s+12\s+mesi/gi, "ultim$1 dodici mesi");
  set("spesaAnnua", trova(t12, /spesa\s+(?:annua|totale\s+(?:degli|negli)\s+ultimi\s+dodici\s+mesi|sostenuta)[^0-9€\n]{0,60}?(?:€|euro)?\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i)
    || trova(t, /(\d{1,3}(?:\.\d{3})*,\d{2})\s*€\s*spesa\s+annua\b/i));
  const canone = trova(t, /canone\s+(?:di\s+)?(?:abbonamento\s+(?:alla\s+)?(?:televisione|tv)|rai)[^0-9€\n]{0,60}?(?:€|euro)?\s*(\d{1,3},\d{2})/i);
  if (canone) c.canoneRai = canone;
  else if (/canone\s+(?:rai|tv|di\s+abbonamento\s+alla\s+televisione)/i.test(t)) c.canoneRai = { valore: true, frase: "canone RAI citato in bolletta" };
  if (tipo === "LUCE") {
    set("potenza", trova(t, /potenza\s+(?:contrattualmente\s+)?impegnata[^0-9]{0,40}?(\d+(?:[.,]\d+)?)\s*kW\b/i));
    if (!c.potenza) set("potenza", trova(t, /quota\s+potenza\s+(\d+(?:[.,]\d+)?)\s*kW\s*x/i));
    const ff = fascePeriodo(t, c.consumoPeriodo?.valore);
    if (ff) Object.assign(c, ff);
    else {
      for (const f of ["F1", "F2", "F3"]) set(f, fascia(t, f));
      // se la somma non torna con il consumo del periodo sono le fasce dell'anno (o lette male): non le uso
      const s = ["F1", "F2", "F3"].reduce((a, f) => a + (c[f]?.valore || 0), 0), q = c.consumoPeriodo?.valore;
      if (q > 0 && s > 0 && Math.abs(s - q) > Math.max(2, q * 0.03)) for (const f of ["F1", "F2", "F3"]) delete c[f];
    }
    if (/non\s+residente/i.test(t)) c.residente = { valore: false, frase: "«non residente»" };
    else if (/(?:domestic[oa]\s+residente|uso\s+domestico\s+residente|cliente\s+residente|residente\s*:\s*s[iì])/i.test(t)) c.residente = { valore: true, frase: "«domestico residente»" };
  } else {
    const cat = trova(t, /(?:categoria|tipologia)\s+d['’]?\s*uso[^A-Za-z0-9]{0,10}(C[123]|riscaldamento|cottura[^.\n]{0,40}|uso\s+tecnologico)/i, (m) => m[1]);
    if (cat) {
      const v = cat.valore.toLowerCase();
      cat.valore = v === "c1" || /^riscaldamento/.test(v) ? "riscaldamento" : v === "c2" || /cottura/.test(v) ? "cottura" : "entrambi";
      c.uso = cat;
    } else {
      const m = trova(t, /tipologia\s+(?:d['’]\s*)?uso\s*:?\s*((?:(?!classe|codice|matricola|coefficiente)[^:]){3,70})/i, (x) => x[1]);
      if (m) {
        const ris = /risc/i.test(m.valore), cot = /cott|cucin|acqua/i.test(m.valore);
        if (ris || cot) c.uso = { valore: ris && cot ? "entrambi" : ris ? "riscaldamento" : "cottura", frase: m.frase };
      }
    }
    set("coeffC", trova(t, /coefficiente\s+(?:di\s+(?:conversione|correzione)\s*)?\(?C\)?[^0-9]{0,20}(\d[.,]\d{3,6})/i));
  }
  // comune di fornitura: "CAP COMUNE (PR)" vicino a "fornitura"
  const parte = (() => { const i = t.search(/(?:indirizzo|luogo|punto|sede)\s+di\s+fornitura|fornitura\s+(?:in|presso)/i); return i >= 0 ? t.slice(i, i + 400) : t; })();
  const reCap = /\b(\d{5})\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ'’. -]{1,40}?)\s*\(?\b([A-Z]{2})\b\)?/g;
  for (const testoZona of [parte, t]) {
    let m;
    reCap.lastIndex = 0;
    while ((m = reCap.exec(testoZona))) {
      const nome = m[2].trim().toLowerCase(), sigla = m[3].toUpperCase();
      const com = comuni.find((x) => x.sigla === sigla && x.nome.toLowerCase() === nome) || comuni.find((x) => x.sigla === sigla && nome.startsWith(x.nome.toLowerCase()));
      if (com) { c.comune = { valore: com, frase: `…${m[0].trim()}…` }; break; }
    }
    if (c.comune) break;
  }
  // consumo medio (giornaliero, mensile o annuo) e storico dei consumi, se la bolletta li riporta
  const medio = trova(t, new RegExp(String.raw`consumo\s+medio\s+(giornaliero|mensile|annuo|al\s+giorno|al\s+mese)[^0-9]{0,60}?${N}\s*${U}`, "i"),
    (m) => ({ q: num(m[2]), per: /giorn/i.test(m[1]) ? "giorno" : /me[sn]s?/i.test(m[1]) ? "mese" : "anno" }));
  if (medio && medio.valore.q != null) c.consumoMedio = medio;
  const st = storicoConsumi(t, U, { al: c.periodo?.valore.al, annuo: c.consumoAnnuo?.valore, periodo: c.consumoPeriodo?.valore });
  if (tipo === "LUCE" && !c.F1 && c.periodo && c.consumoPeriodo) {
    const nel = st.filter((x) => x.fasce && x.dal >= c.periodo.valore.dal && x.al <= c.periodo.valore.al);
    const s = [0, 1, 2].map((i) => nel.reduce((a, x) => a + x.fasce[i], 0));
    if (nel.length && Math.abs(s[0] + s[1] + s[2] - c.consumoPeriodo.valore) <= 2) ["F1", "F2", "F3"].forEach((f, i) => { c[f] = { valore: s[i], frase: "grafico dei consumi per fascia, mesi di questa bolletta" }; });
  }
  if (st.length) c.storico = { valore: st, frase: `${st.length} periodi nello storico dei consumi` };
  if (!c.consumoAnnuo && st.length) {
    const r = consumiDaBollette(st.map((x) => ({ ...x })));
    if (r && r.coperti >= 11) c.consumoAnnuo = { valore: Math.round(Object.values(r.mesi).reduce((a, b) => a + b, 0)), frase: "somma dello storico dei consumi degli ultimi 12 mesi" };
  }
  // dettaglio importi (righe con prezzo unitario × quantità): cosa si paga e prezzi dell'offerta
  // se non c'è l'elenco delle righe bastano lo «Scontrino dell'energia» e il «Box dell'offerta», obbligatori in ogni bolletta
  const det = analizzaDettaglio(testo) || analizzaScontrino(t, { forn: tipo, periodo: c.periodo?.valore, consumo: c.consumoPeriodo?.valore });
  if (det && det.forn === tipo) {
    c.dettaglio = { valore: det, frase: det.daScontrino ? "scontrino dell'energia e box dell'offerta" : `${det.righe.length} righe nel dettaglio importi` };
    if (!c.consumoPeriodo && det.consumo > 0) c.consumoPeriodo = { valore: det.consumo, frase: "somma dei consumi nelle righe «Energia» del dettaglio importi" };
    if (!c.periodo && det.periodo) c.periodo = { valore: det.periodo, frase: "periodo delle righe del dettaglio importi" };
    const kw = det.righe.find((r) => /potenza/i.test(r.descr) && typeof r.quantita === "string" && /kW/.test(r.quantita));
    if (tipo === "LUCE" && kw && (!c.potenza || /€\s*\/\s*kW/.test(c.potenza.frase))) c.potenza = { valore: num(/kW\s*([\d,]+)/.exec(kw.quantita)[1]), frase: `«${kw.descr} … ${kw.quantita}»` };
    if (det.canone && typeof c.canoneRai?.valore !== "number") c.canoneRai = { valore: det.canone, frase: "righe del canone di abbonamento alla televisione" };
  }
  const vend = trova(t, VENDITORI, (m) => m[1]);
  if (vend) c.venditore = vend;
  if (tipo === "LUCE" && !c.consumoPeriodo && c.F1 && c.F2 && c.F3) c.consumoPeriodo = { valore: c.F1.valore + c.F2.valore + c.F3.valore, frase: "somma delle fasce F1+F2+F3" };
  if (!c.consumoAnnuo) avvisi.push("Non trovo il consumo annuo: controlla la sezione «consumi» della bolletta.");
  if (!c.codiceOfferta) avvisi.push("Non trovo il codice offerta (32 caratteri): senza, non posso ritrovare la tua offerta nel catalogo ARERA.");
  return { tipo, campi: c, avvisi };
}

/** Ripartisce il consumo di un periodo sui mesi solari, in proporzione ai giorni. {"AAAA-MM": quantità} */
export function consumoPerMese(dal, al, q) {
  const d0 = Date.parse(dal + "T00:00:00Z"), d1 = Date.parse(al + "T00:00:00Z");
  const giorni = Math.round((d1 - d0) / 86400000) + 1;
  const out = {};
  for (let d = d0; d <= d1; d += 86400000) {
    const k = new Date(d).toISOString().slice(0, 7);
    out[k] = (out[k] || 0) + q / giorni;
  }
  return out;
}

/**
 * Dalle bollette salvate ricostruisce i consumi dei 12 mesi solari (1..12) più recenti coperti.
 * Restituisce {mesi:{1..12}, coperti:n, daStima:[mesi mancanti]} oppure null.
 */
export function consumiDaBollette(bollette) {
  const perMese = {}, daStorico = {};
  for (const b of bollette) {
    if (!b.dal || !b.al || !(b.consumo > 0)) continue;
    for (const [k, v] of Object.entries(consumoPerMese(b.dal, b.al, b.consumo))) perMese[k] = (perMese[k] || 0) + v;
  }
  // storico riportato nelle bollette: riempie solo i mesi non coperti da una bolletta (vince la bolletta più recente)
  for (const b of [...bollette].sort((a, b) => (a.al || "").localeCompare(b.al || ""))) {
    for (const x of b.storico || []) {
      if (!(x.consumo >= 0)) continue;
      for (const [k, v] of Object.entries(consumoPerMese(x.dal, x.al, x.consumo))) {
        if (!(k in daStorico) || daStorico[k].src !== x) daStorico[k] = { v: (daStorico[k]?.src === x ? daStorico[k].v : 0) + v, src: x };
      }
    }
  }
  for (const [k, { v }] of Object.entries(daStorico)) if (!(k in perMese)) perMese[k] = v;
  const chiavi = Object.keys(perMese).sort();
  if (!chiavi.length) return null;
  const ultimi = {};
  for (const k of chiavi) ultimi[Number(k.slice(5))] = { v: perMese[k], k }; // il più recente per ogni mese solare vince
  const mesi = {}, mancanti = [];
  for (let m = 1; m <= 12; m++) { if (ultimi[m]) mesi[m] = Math.round(ultimi[m].v * 10) / 10; else mancanti.push(m); }
  return { mesi, coperti: 12 - mancanti.length, mancanti };
}

/** Fasce del solo periodo fatturato: dal riquadro dei consumi oppure per differenza tra le letture. */
function fascePeriodo(t, totale) {
  const ok = (v) => v.every((x) => x != null && x >= 0) && v.some((x) => x > 0) && (!(totale > 0) || Math.abs(v[0] + v[1] + v[2] - totale) <= Math.max(2, totale * 0.01));
  const esito = (v, frase) => Object.fromEntries(["F1", "F2", "F3"].map((f, i) => [f, { valore: v[i], frase }]));
  const r = new RegExp(String.raw`consumo\s+(?:rilevato|fatturato|effettivo)[^€]{0,60}?\bF1\s*:?\s*${N}\s*kWh\s*F2\s*:?\s*${N}\s*kWh\s*F3\s*:?\s*${N}\s*kWh`, "i").exec(t);
  if (r) { const v = [num(r[1]), num(r[2]), num(r[3])]; if (ok(v)) return esito(v, "riquadro del consumo rilevato nel periodo"); }
  if (!(totale > 0)) return null;
  const righe = [...t.matchAll(new RegExp(String.raw`(\d{2}\/\d{2}\/\d{4})\s+${N}\s+${N}\s+${N}(?![\d.,])(?!\s*(?:€|%))`, "g"))]
    .map((m) => ({ d: data(m[1]), v: [num(m[2]), num(m[3]), num(m[4])] })).sort((a, b) => a.d.localeCompare(b.d));
  if (righe.length < 2) return null;
  const v = righe.at(-1).v.map((x, i) => Math.round((x - righe[0].v[i]) * 100) / 100);
  return ok(v) ? esito(v, "differenza tra la prima e l'ultima lettura") : null;
}

const MESI3 = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const ultimoGiorno = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/**
 * Storico dei consumi ("Andamento/Storico dei consumi", grafico o tabella): righe "mese anno quantità"
 * oppure "dal–al quantità". Restituisce [{dal, al, consumo}] ordinati.
 */
export function storicoConsumi(t, U = "kWh", noto = {}) {
  const tab = storicoTabella(t, U) || storicoFasce(t, noto);
  if (tab) return tab;
  const i = t.search(/(?:storico|andamento|riepilogo)\s+(?:dei\s+)?consumi|consumi\s+(?:degli\s+)?ultimi/i);
  if (i < 0) return [];
  const z = t.slice(i, i + 2500).replace(/potenza\s+(?:massima|mensile)[\s\S]*$/i, "");
  const out = [];
  const reM = new RegExp(String.raw`\b(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-z]*\.?[\s/'-]*(20\d{2}|\d{2})(?!\d)\s*:?\s*${N}(?![\d.,])\s*(?:${U})?(?!\s*(?:€|euro|%|\/))`, "gi");
  let m;
  while ((m = reM.exec(z))) {
    const mese = MESI3.indexOf(m[1].toLowerCase()) + 1, anno = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    const q = num(m[3]);
    if (q == null || anno < 2015 || anno > 2100) continue;
    const mm = String(mese).padStart(2, "0");
    out.push({ dal: `${anno}-${mm}-01`, al: `${anno}-${mm}-${ultimoGiorno(anno, mese)}`, consumo: q });
  }
  if (!out.length) {
    const reP = new RegExp(String.raw`(\d{2}[/.-]\d{2}[/.-]\d{4})\s*(?:-|–|al)\s*(\d{2}[/.-]\d{2}[/.-]\d{4})[^0-9€]{0,20}?${N}(?![\d.,])\s*(?:${U})?(?!\s*(?:€|euro|%|\/))`, "gi");
    while ((m = reP.exec(z))) {
      const q = num(m[3]), dal = data(m[1]), al = data(m[2]);
      if (q != null && dal && al && al > dal && Date.parse(al) - Date.parse(dal) < 200 * 864e5) out.push({ dal, al, consumo: q });
    }
  }
  // tieni un valore per periodo, in ordine
  const visti = new Map();
  for (const x of out) visti.set(x.dal + x.al, x);
  return [...visti.values()].sort((a, b) => a.dal.localeCompare(b.dal));
}

const meseIso = (anno, mese, q) => { const mm = String(mese).padStart(2, "0"); return { dal: `${anno}-${mm}-01`, al: `${anno}-${mm}-${ultimoGiorno(anno, mese)}`, consumo: q }; };
/** Tabella con i mesi in testa («Giu 2025 Lug 2025 …») e sotto una riga di totali («Tot - - 112 172 …»). */
function storicoTabella(t, U) {
  const testa = /(?:\b(?:gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-z]*\.?\s*20\d{2}\s+){6,}/i.exec(t);
  if (!testa) return null;
  const mesi = [...testa[0].matchAll(/([a-z]{3})[a-z]*\.?\s*(20\d{2})/gi)].map((m) => [Number(m[2]), MESI3.indexOf(m[1].toLowerCase()) + 1]);
  const dopo = t.slice(testa.index + testa[0].length, testa.index + testa[0].length + 1500);
  const r = new RegExp(String.raw`\b(?:Tot(?:ale)?|${U})\s+((?:(?:-|\d[\d.,]*)\s+){${mesi.length}})`, "i").exec(dopo + " ");
  if (!r) return null;
  const v = r[1].trim().split(/\s+/);
  return mesi.map(([a, m], i) => (v[i] === "-" ? null : meseIso(a, m, num(v[i])))).filter((x) => x && x.consumo != null);
}
/**
 * Grafico senza mesi scritti: per ogni fascia una fila di numeri che finisce con l'ultimo mese fatturato.
 * Lo uso solo se gli ultimi 12 valori fanno proprio il consumo annuo dichiarato.
 */
function storicoFasce(t, { al, annuo, periodo } = {}) {
  if (!al || !(annuo > 0)) return null;
  const i = t.search(/storico\s+(?:dei\s+)?consumi/i);
  if (i < 0) return null;
  const z = t.slice(i, i + 1200).replace(/potenza\s+massima[\s\S]*$/i, "").replace(/^[^0-9]*(?:20\d{2}\s+)+/, "");
  // la coda di una fascia e l'inizio della successiva sono attaccati: la lunghezza della prima fila dice dove dividere
  const file = z.replace(/Fascia\s+F[123]/gi, "|").split("|").map((x) => (x.match(/\d+(?:,\d+)?/g) || []).map(num));
  if (file.length !== 4) return null;
  const n1 = file[0].length;
  if (n1 < 3 || file[1].length < n1 || file[2].length < n1) return null;
  const serie = [];
  for (let k = 0; k < 3; k++) {
    const testa = k === 0 ? file[0] : file[k].slice(-n1), coda = k === 2 ? file[3] : file[k + 1].slice(0, file[k + 1].length - n1);
    serie.push([...testa, ...coda]);
  }
  const n = serie[0].length;
  if (n < 12 || serie.some((s) => s.length !== n)) return null;
  const tot = serie[0].map((_, j) => serie[0][j] + serie[1][j] + serie[2][j]);
  if (Math.abs(tot.slice(-12).reduce((a, b) => a + b, 0) - annuo) > Math.max(2, annuo * 0.01)) return null;
  const [a, m] = al.split("-").map(Number);
  return tot.map((q, j) => { const d = new Date(Date.UTC(a, m - 1 - (n - 1 - j), 1)); return { ...meseIso(d.getUTCFullYear(), d.getUTCMonth() + 1, q), fasce: serie.map((s) => s[j]) }; });
}

/** Bolletta del Servizio a Tutele Graduali: lo dicono l'offerta o il codice, non una citazione nelle note (ogni bolletta ne parla nel mix energetico). */
export function bollettaSTG(testo, nomeOfferta = "") {
  const t = normalizza(testo);
  if (/tutel[ae]\s+graduali|\bSTG\b/i.test(nomeOfferta || "")) return true;
  if (/mercato\s+libero/i.test(t.slice(0, 4000)) || /tipologia\s+(?:di\s+)?offerta\s*:?\s*(?:a\s+)?prezzo\s+(?:fisso|variabile)/i.test(t)) return false;
  return /(?:offerta|servizio|mercato)\s*:?\s*(?:servizio\s+)?(?:a|di|delle)?\s*tutel[ae]\s+graduali|\bSTG\b/i.test(t);
}
