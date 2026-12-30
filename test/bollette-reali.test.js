// Bollette vere (rese anonime): Enel sintetica luce e gas, senza elementi di dettaglio, e Plenitude con il dettaglio a colonne.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analizzaBolletta, codiceOfferta } from "../src/bolletta-pdf.js";
import { offertaDaDettaglio } from "../src/bolletta-dettaglio.js";
import { controllaBolletta } from "../src/controllo.js";
import { contesto, daCte, bollettaPersonalizzata } from "../src/bolletta.js";

const leggi = (f) => analizzaBolletta(readFileSync(new URL(`./fixtures/bollette/${f}.txt`, import.meta.url), "utf8"), [{ istat: "051026", nome: "Montevarchi", sigla: "AR", provincia: "051", regione: "09" }]);
const val = (a, ...k) => k.map((x) => a.campi[x]?.valore);
const somma12 = (a) => a.campi.storico.valore.slice(-12).reduce((s, x) => s + x.consumo, 0);

test("Enel gas sintetica", () => {
  const a = leggi("enel-sintetica-gas"), d = a.campi.dettaglio.valore;
  assert.equal(a.tipo, "GAS");
  assert.deepEqual(val(a, "codiceOfferta", "nomeOfferta", "consumoAnnuo", "consumoPeriodo", "totale", "uso", "scadenzaPrezzi"),
    ["000142GNFML01XXRESECAN0000101509", "Con Noi Fix Gas", 767, 120, 164.25, "entrambi", "2027-07-31"]);
  assert.deepEqual(a.campi.periodo.valore, { dal: "2026-10-01", al: "2026-11-30" });
  assert.equal(a.campi.consumoMedio.valore.per, "mese");
  assert.equal(somma12(a), 767);
  assert.equal(a.campi.storico.valore.at(-1).consumo, 99);
  assert.deepEqual(d.offerta.prezzi, { F0: 0.39 });
  assert.equal(d.offerta.quotaVenditaMese, 9);
  assert.deepEqual(d.totali, { vendita: 65.64, rete: 42.03, oneri: 4.77, imposte: 51.81, bolletta: 164.25, daPagare: 164.25 });
  assert.equal(offertaDaDettaglio(d).prezzoSmc, 0.39);
});

test("Enel luce sintetica: le fasce sono quelle del periodo, non dell'anno", () => {
  const a = leggi("enel-sintetica-luce"), d = a.campi.dettaglio.valore;
  assert.deepEqual(val(a, "codiceOfferta", "nomeOfferta", "consumoAnnuo", "consumoPeriodo", "totale", "potenza", "F1", "F2", "F3"),
    ["000142ENFML01XXRESECAN0000101526", "Con Noi Fix", 2680, 502, 150.76, 3, 11, 71, 420]);
  assert.equal(somma12(a), 2680);
  assert.deepEqual(d.offerta.prezzi, { F0: 0.128546 });
  assert.equal(d.offerta.cdispd, 0.01707);
  assert.ok(Math.abs(d.offerta.quotaVenditaMese - 9) < 0.02);
  assert.match(d.tipoPrezzo, /^fisso/);
});

test("Plenitude luce: righe a colonne, sconto domiciliazione, storico senza mesi scritti", () => {
  const a = leggi("plenitude-luce"), d = a.campi.dettaglio.valore, o = offertaDaDettaglio(d, "Plenitude");
  assert.deepEqual(val(a, "codiceOfferta", "consumoAnnuo", "consumoPeriodo", "totale", "potenza", "spesaAnnua", "F1", "F2", "F3", "scadenzaPrezzi"),
    ["026160EPFML27XX0LFIXASVRBK010725", 668, 95, 79.87, 6, 502.57, 9, 28, 58, "2027-01-01"]);
  assert.equal(a.campi.storico.valore.length, 18);
  assert.deepEqual([d.totali.vendita, d.totali.rete, d.totali.oneri, d.totali.imposte], [38.35, 28.96, 3.15, 9.41]);
  assert.deepEqual([o.prezzi.F0, o.quotaFissaAnnua, o.perdite, o.altriKwh], [0.125, 144, "tutto", -0.00625]);
});

test("controllo della bolletta con l'offerta ricostruita dalla stessa bolletta: tutto torna", () => {
  for (const f of ["enel-sintetica-gas", "enel-sintetica-luce", "plenitude-luce"]) {
    const d = leggi(f).campi.dettaglio.valore;
    assert.equal(controllaBolletta(d, daCte({ id: "x", ...offertaDaDettaglio(d) })).esito, "ok", f);
  }
});

test("dai prezzi letti si ricalcola l'importo vero della bolletta", () => {
  const ctx = contesto(JSON.parse(readFileSync(new URL("../data/dati.json", import.meta.url))));
  const com = { provincia: "051", regione: "09" };
  for (const [f, extra] of [["enel-sintetica-luce", { luce: { potenzaKw: 3, annuo: 2680 } }], ["plenitude-luce", { luce: { potenzaKw: 6, annuo: 668 } }], ["enel-sintetica-gas", { gas: { annuo: 767, uso: "entrambi", zona: "D" } }]]) {
    const a = leggi(f), c = a.campi, off = daCte({ id: "x", ...offertaDaDettaglio(c.dettaglio.valore) });
    const u = { comune: com, residente: true, ingresso: "2026-10", bollettaWeb: true, domiciliazione: true, ...extra };
    const q = c.consumoPeriodo.valore, p = c.periodo.valore;
    const b = bollettaPersonalizzata(off, u, ctx, { ...p, kwh: q, smc: q, consumo: q });
    // gas: accise e IVA in bolletta seguono il consumo da inizio anno, qui si confronta la parte del venditore
    const [mio, vero, max] = off.forn === "GAS"
      ? [b.risultato.voci.filter((v) => v.gruppo === "vendita").reduce((s, v) => s + v.importo, 0), c.dettaglio.valore.totali.vendita, 0.02]
      : [b.risultato.totale, c.totale.valore, 0.01];
    assert.ok(Math.abs(mio - vero) / vero < max, `${f}: ${mio} invece di ${vero}`);
  }
});

test("prezzo variabile: il prezzo del mese non diventa uno spread; codici offerta di ogni tipo", () => {
  const d = structuredClone(leggi("enel-sintetica-luce").campi.dettaglio.valore);
  d.tipoPrezzo = "variabile, come dichiarato in bolletta";
  assert.equal(offertaDaDettaglio(d), null);
  assert.equal(codiceOfferta("Codice offerta: 026160 EPFML27XX0LFIXASVRBK010725 Tipologia").valore, "026160EPFML27XX0LFIXASVRBK010725");
});

test("Tutele Graduali: solo se è davvero l'offerta, non se è citata nelle note", async () => {
  const { bollettaSTG } = await import("../src/bolletta-pdf.js");
  const enel = readFileSync(new URL("./fixtures/bollette/enel-sintetica-luce.txt", import.meta.url), "utf8") + " energia venduta nel Mercato Libero, nel servizio di Tutele Graduali e nel Servizio di Salvaguardia";
  assert.equal(bollettaSTG(enel, "Con Noi Fix"), false);
  assert.equal(bollettaSTG("Hera Comm S.p.A. Offerta: Servizio a Tutele Graduali Codice offerta 000123ESVML01XXSTGDOMESTICO00001"), true);
});
