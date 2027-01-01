import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { contesto, simulaOfferta, totaleMesi, eVariabile } from "../src/bolletta.js";
import { scomponi } from "../src/scomposizione.js";

const dati = JSON.parse(fs.readFileSync(new URL("../data/dati.json", import.meta.url)));
const cat = JSON.parse(fs.readFileSync(new URL("../www/catalogo-iniziale.json", import.meta.url)));
const u = { ingresso: "2027-02", residente: true, bollettaWeb: true, domiciliazione: true, comune: { regione: "09", provincia: "051" },
  luce: { attiva: true, potenzaKw: 3, annuo: 2680, canoneRai: true }, gas: { attiva: true, annuo: 767, uso: "entrambi", zona: "D" } };
const ctx = contesto(dati, cat.parametri);

test("scomposizione: su ogni offerta del catalogo le righe sommano al totale delle 12 bollette", () => {
  let n = 0;
  for (const o of cat.offerte) {
    const mesi = simulaOfferta(o, u, ctx), s = scomponi(o, mesi), tot = totaleMesi(mesi);
    assert.ok(Math.abs(s.totale + s.canone - tot) < 0.02, `${o.id}: ${s.totale} + ${s.canone} ≠ ${tot}`);
    assert.ok(Math.abs(s.righe.reduce((a, r) => a + r.anno, 0) - s.totale) < 0.08, o.id);
    for (const m of mesi) for (const v of m.risultato.voci) if (v.gruppo === "vendita") assert.ok(v.parte, `${o.id}: ${v.descrizione}`);
    n++;
  }
  assert.ok(n > 3000);
});
test("scomposizione: le perdite sono a parte solo se si aggiungono al prezzo pubblicato", () => {
  const base = { id: "x", forn: "LUCE", fasce: "01", reg: [], disp: [], sc: [], cond: [], idx: [], comp: [{ n: "Energia", m: "04", p: [{ u: "03", pr: 0.1 }] }, { n: "Fissa", m: "01", p: [{ u: "01", pr: 120 }] }] };
  const inc = { ...base, tipo: "fisso", perditeIncluse: true }, esc = { ...base, tipo: "fisso", perditeIncluse: false }, vari = { ...base, tipo: "variabile", idx: [{ c: "01" }] };
  const S = (o) => scomponi(o, simulaOfferta(o, u, ctx));
  assert.equal(S(inc).parti.perdite, 0); assert.ok(Math.abs(S(inc).nudo - 0.1) < 1e-4); assert.ok(Math.abs(S(inc).fissaMese - 10) < 0.01);
  assert.ok(Math.abs(S(esc).parti.perdite / S(esc).consumo - 0.01) < 1e-4); assert.ok(Math.abs(S(esc).nudo - 0.1) < 1e-4);
  const v = S(vari); assert.ok(eVariabile(vari)); assert.ok(Math.abs(v.parti.perdite - v.parti.indice * 0.1) < 0.1);
});
