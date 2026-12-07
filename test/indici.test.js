import { test } from "node:test";
import assert from "node:assert/strict";
import { leggiFasce, leggiBollettino, aSmc } from "../scripts/indici-fonti.mjs";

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

test("Bollettino ARERA senza dati gas: nessun valore inventato", () => {
  const b = leggiBollettino(ARERA_10_11_2026.replace(/IG Index GME\(2\)[^\n]*/, "IG Index GME (2)"));
  assert.equal(b.ig, null);
});
