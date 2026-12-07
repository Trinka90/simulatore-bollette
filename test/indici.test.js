import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiFasce, leggiBollettino, leggiGasGme, aSmc } from "../scripts/indici-fonti.mjs";

// Testo dei PDF ufficiali (GME e ARERA), come lo estrae il lettore PDF.
const GME_MAGGIO_2026 = `Prezzo medio di acquisto per fasce orarie* Maggio 2026 €/MWh
F1: ore di punta (peak) (220 ore) 107,17
F2: ore intermedie (mid-level) (180 ore) 131,44
F3: ore fuori punta (off-peak) (344 ore) 120,81
*come definite dalla delibera dell'ARERA n°181 del 2006`;

const GME_OTTOBRE_2026 = `Prezzo medio di acquisto per fasce orarie* Ottobre 2026 €/MWh
F1: ore di punta (peak) (242 ore) 233,39
F2: ore intermedie (mid-level) (190 ore) 252,14
F3: ore fuori punta (off-peak) (313 ore) 215,88`;

const ARERA_10_11_2026 = `Indice Weekend 14-15/11 11/11/2026(3) 10/11/2026(3) Ottobre 2026(6) Anno 2025(6)
[€/MWh] [€/MWh] [€/MWh] [€/MWh] [€/MWh]
Energia elettrica
PUN index GME(1) 270,9 293,9 230,8 115,9
Clean Spark Spread(4) 77,9 94,5
Gas
IG Index GME(2) 86,8 85,8 88,4 38,5
Prezzo TTF(5) 82,6`;

test("PDF GME per fasce: valori in €/kWh e medie F0/F23 pesate sulle ore", () => {
  const v = leggiFasce(GME_MAGGIO_2026, 2026, 5);
  // Valori già in dati.json, ricavati a mano a suo tempo
  assert.equal(v.F1, 0.10717);
  assert.ok(Math.abs(v.F0 - 0.119351) < 2e-5, `F0 ${v.F0}`);
  assert.ok(Math.abs(v.F23 - 0.124464) < 2e-5, `F23 ${v.F23}`);
  // Ottobre: il monorario coincide con il PUN mensile del bollettino ARERA (230,8 €/MWh)
  assert.ok(Math.abs(leggiFasce(GME_OTTOBRE_2026, 2026, 10).F0 * 1000 - 230.8) < 0.1);
});

test("PDF GME come lo legge pdf.js (etichette prima dei valori)", () => {
  const t = "Prezzo medio di acquisto per fasce orarie*  €/MWh  F1 : ore di punta (peak)  F2 : ore intermedie (mid-level)  F3 : ore fuori punta (off-peak) *come de fi nite dalla delibera dell'ARERA n°181 del 2006  Novembre 2026 (231 ore)   274,27  (169 ore)   259,16  (320 ore)   225,05";
  const v = leggiFasce(t, 2026, 11);
  assert.deepEqual([v.F1, v.F2, v.F3], [0.27427, 0.25916, 0.22505]);
});

test("PDF GME: rifiuta mese sbagliato e ore che non tornano", () => {
  assert.throws(() => leggiFasce(GME_MAGGIO_2026, 2026, 6), /non è di Giugno/);
  assert.throws(() => leggiFasce(GME_MAGGIO_2026.replace("344 ore", "300 ore"), 2026, 5), /ore totali/);
});

test("Bollettino ARERA: colonna del mese, IG Index e TTF", () => {
  const b = leggiBollettino(ARERA_10_11_2026);
  assert.deepEqual(b.mese, { anno: 2026, mese: 10 });
  assert.equal(b.pun, 230.8);
  assert.equal(b.ig, 88.4);
  assert.equal(b.ttf, 82.6);
  assert.equal(aSmc(b.ig), 0.935537);
});

test("Bollettino ARERA come lo legge pdf.js (numeri spezzati)", () => {
  const t = "Indice   Weekend   14 - 15 / 11   1 1 / 1 1 /2026 (3)   10 / 1 1 /2026 (3)   Ottobre   202 6 (6)   Anno 2025 (6)  [€/MWh]   [€/MWh]  Energia elettrica  PUN index GME (1)   270,9   293,9   230,8   115,9  Clean Spark Spread (4)   77,9   94,5  Gas  IG Index GME (2)   86,8   8 5 , 8   88,4   38,5  Prezzo TTF (5)   82,6  Dati sugli stoccaggi ( 7 )";
  const b = leggiBollettino(t);
  assert.deepEqual([b.mese, b.pun, b.ig, b.ttf], [{ anno: 2026, mese: 10 }, 230.8, 88.4, 82.6]);
});

test("Bollettino ARERA senza dati gas: nessun valore inventato", () => {
  const b = leggiBollettino(ARERA_10_11_2026.replace(/IG Index GME\(2\)[^\n]*/, "IG Index GME (2)"));
  assert.equal(b.ig, null);
});

test("PDF gas GME: media MGP-GAS del mese e prezzi a termine", () => {
  const t = "Mercati del Gas  ottobre 2026  Mercato del giorno prima (MGP-GAS) Prodotti  Prezzo minimo  CY-2027   -   -   72,84   13,4%  Q-2027-01   -   -   97,93   29,5%  M-2026-11   -   -   85,76  M-2026-12   -   -   96,78  M-2027-01   -   -   98,66  BoM-2026-11   -   -   96,70  Prezzo. €/MWh   Volumi. MWh  Nds   Medio   Var   Minimo   Massimo   Totale   Var   Prodotti Giornalieri   Prodotto WE  Negoziazione continua   88,12   +167,7%   72,30   113,00   11.789.736   -5,0%  Prezzo. €/MWh Negoziazione continua   89,27";
  const g = leggiGasGme(t, 2026, 10);
  assert.equal(g.prezzo, 88.12);
  assert.deepEqual(g.forward, { "2026-11": 85.76, "2026-12": 96.78, "2027-01": 98.66, "2027-02": 97.93, "2027-03": 97.93 });
  assert.throws(() => leggiGasGme(t, 2026, 9), /non è di Settembre/);
});

test("dati.json pubblicato: struttura e valori plausibili (lo legge l'app)", async () => {
  const { readFileSync } = await import("node:fs");
  const d = JSON.parse(readFileSync(new URL("../data/dati.json", import.meta.url)));
  assert.ok(d.regolate && d.indici?.pun?.mesi && d.indici?.psv?.mesi && d.tariffe?.luce);
  for (const [k, v] of Object.entries(d.indici.pun.mesi)) {
    assert.match(k, /^\d{4}-\d{2}$/);
    for (const f of ["F0", "F1", "F2", "F3", "F23"]) assert.ok(v[f] > 0.01 && v[f] < 1.5, `PUN ${k} ${f}`);
  }
  for (const [k, v] of Object.entries(d.indici.psv.mesi)) assert.ok(v > 0.05 && v < 5, `gas ${k}`);
  for (const [k, v] of Object.entries(d.indici.psv.forward || {})) assert.ok(v > 0.05 && v < 5, `gas a termine ${k}`);
  assert.ok(d.indici.metodo_simulazione.psv_centrale > 0.05);
  // il motore calcola senza errori un anno con i dati nuovi
  const { simulaLuce, simulaGas } = await import("../src/simulazione.js");
  const U = { luce: { potenzaKw: 3, residente: true, consumoAnnuoKwh: 2700, canoneRai: false }, gas: { consumoAnnuoSmc: 800 } };
  const oggi = new Date(), ini = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
  const l = simulaLuce({ fornitura: "LUCE", tipoPrezzo: "indicizzato", prezzi: { F0: 0.01 }, perdite: "indice" }, U, d.tariffe, d.indici, ini);
  const g = simulaGas({ fornitura: "GAS", tipoPrezzo: "indicizzato", prezzoSmc: 0.05 }, U, d.tariffe, d.indici, ini);
  for (const m of [...l, ...g]) assert.ok(Number.isFinite(m.risultato.totale) && m.risultato.totale > 0);
});
