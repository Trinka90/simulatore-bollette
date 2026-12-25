// Schermata principale: costo del secondo anno e controllo della bolletta contro il contratto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contesto, simulaOfferta, totaleMesi } from "../src/bolletta.js";
import { secondoAnno } from "../src/scelta.js";
import { controllaBolletta } from "../src/controllo.js";
import { analizzaDettaglio } from "../src/bolletta-dettaglio.js";

const ctx = contesto(JSON.parse(readFileSync(new URL("./fixtures/dati-riferimento.json", import.meta.url))));
const u = { comune: { provincia: "051", regione: "09" }, residente: true, ingresso: "2026-10", bollettaWeb: true, domiciliazione: true,
  luce: { potenzaKw: 3, annuo: 2400, mesi: null, canoneRai: false } };
const base = { id: "b", forn: "LUCE", tipo: "fisso", durata: 36, fasce: "01", idx: [], disp: [], reg: [], cond: [], perditeIncluse: true,
  comp: [{ n: "Prezzo", m: "04", p: [{ f: "01", pr: 0.12, u: "03" }] }, { n: "Quota", m: "01", p: [{ f: null, pr: 96, u: "01" }] }], sc: [] };
const sc = (n, pr, uu, val, extra = {}) => ({ n, d: n, val, iva: true, cond: "00", p: [{ u: uu, pr }], ...extra });
const anno2 = (off) => secondoAnno(off, u, ctx, totaleMesi(simulaOfferta(off, u, ctx)));
const vicino = (a, b, m) => assert.ok(Math.abs(a - b) < 0.1, `${m}: ${a} vs ${b}`);

test("secondo anno: i bonus d'ingresso finiscono, gli sconti stabili restano", () => {
  vicino(anno2(base).aumento, 0, "senza sconti");
  assert.equal(anno2(base).bloccato, true);
  vicino(anno2({ ...base, sc: [sc("Bonus Fornitura 150", 150, "05", "02")] }).aumento, 165, "bonus una tantum + IVA");
  vicino(anno2({ ...base, sc: [sc("Bonus mensile 5 € per 24 mesi", 60, "01", "01")] }).aumento, 0, "sconto di 24 mesi");
  vicino(anno2({ ...base, sc: [sc("Bonus mensile 5 € per 12 mesi", 60, "01", "01")] }).aumento, 66, "sconto di 12 mesi");
  vicino(anno2({ ...base, sc: [sc("Sconto Fedeltà 24 mesi", 48, "05", "03")] }).aumento, -52.8, "sconto del secondo anno");
});

test("secondo anno: finisce il prezzo promozionale", () => {
  const promo = { ...base, comp: [{ n: "Prezzo", m: "04", p: [{ f: "01", pr: 0.1, u: "03", dur: 12 }, { f: "01", pr: 0.15, u: "03" }] }] };
  vicino(anno2(promo).aumento, 2400 * 0.05 * 1.1, "0,05 €/kWh in più");
});

test("controllo bolletta: prezzo e quota fissa contro il contratto", () => {
  // bolletta Enel: 0,10818 €/kWh + 10% perdite + 0,0037 di voci extra, 9 €/mese
  const det = analizzaDettaglio(readFileSync(new URL("./fixtures/bollette/enel-dettaglio-luce.txt", import.meta.url), "utf8"));
  const pagato = 0.10818 * 1.1 + det.offerta.extraKwh;
  const off = (pr, quota) => ({ ...base, comp: [{ n: "Prezzo", m: "04", p: [{ f: "01", pr, u: "03" }] }, { n: "Quota", m: "01", p: [{ pr: quota, u: "01" }] }] });
  assert.equal(controllaBolletta(det, off(pagato, 108)).esito, "ok");
  const caro = controllaBolletta(det, off(pagato - 0.02, 84));
  assert.equal(caro.esito, "diverso");
  assert.deepEqual(caro.voci.map((v) => v.ok), [false, false]);
  vicino(caro.voci[0].euro, 0.02 * 219, "euro in più sull'energia");
  vicino(caro.voci[1].euro, 4, "euro in più di quota fissa in due mesi");
  // pagare meno del contratto non è un problema; sconto promesso ma assente: solo segnalato
  assert.equal(controllaBolletta(det, off(pagato + 0.02, 120)).esito, "ok");
  assert.equal(controllaBolletta(det, { ...off(pagato, 108), sc: [sc("Sconto fisso", 24, "01", "01")] }).esito, "parziale");
  // variabile: si controlla solo la quota fissa
  assert.equal(controllaBolletta(det, { ...off(0.01, 108), tipo: "variabile", idx: [{ c: "12" }] }).voci.length, 1);
  assert.equal(controllaBolletta(det, { ...base, forn: "GAS" }), null);
});
