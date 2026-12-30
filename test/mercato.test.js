import test from "node:test";
import assert from "node:assert/strict";
import { posizioneMercato, causaDifferenza } from "../src/mercato.js";
const m = Array.from({ length: 101 }, (_, i) => 500 + i * 5); // 500…1000, metà 750

test("mercato: la più economica, la metà e la cara", () => {
  const a = posizioneMercato(490, m);
  assert.equal(a.livello, "ottima"); assert.equal(a.menoCare, 0); assert.equal(a.barra.io, 0); assert.equal(a.risparmio, 0);
  const b = posizioneMercato(600, m);
  assert.equal(b.livello, "buona"); assert.equal(b.menoCare, 20); assert.equal(b.controMeta, -150);
  assert.equal(posizioneMercato(750, m).livello, "media");
  const d = posizioneMercato(1200, m);
  assert.equal(d.livello, "cara"); assert.equal(d.barra.io, 100); assert.ok(d.fuoriScala); assert.equal(d.piuCare, 0);
});
test("mercato: risparmio piccolo = ottima anche se molte costano un filo meno", () => {
  assert.equal(posizioneMercato(520, m).livello, "ottima");
  assert.equal(posizioneMercato(520, []), null);
});
test("mercato: da cosa dipende la differenza", () => {
  const best = { prezzo: 0.12, fissa: 60, consumo: 2000 };
  assert.equal(causaDifferenza({ prezzo: 0.12, fissa: 140, consumo: 2000 }, best, "LUCE"), "la quota fissa");
  assert.equal(causaDifferenza({ prezzo: 0.16, fissa: 50, consumo: 2000 }, best, "LUCE"), "il prezzo della luce");
  assert.equal(causaDifferenza({ prezzo: 0.15, fissa: 120, consumo: 2000 }, best, "GAS"), "il prezzo del gas e la quota fissa");
  assert.equal(causaDifferenza({ prezzo: 0.12, fissa: 60, consumo: 2000 }, best, "LUCE"), null);
});
