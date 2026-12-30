/* Com'è messa un'offerta rispetto al mercato: posizione, distanza dalla più economica e dalla metà classifica. */

const mediana = (v) => {
  const s = v.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * @param costo spesa in 12 mesi dell'offerta da giudicare
 * @param mercato costi in 12 mesi delle altre offerte (qualsiasi ordine)
 * @param soglia risparmio annuo sotto cui non vale la pena cambiare
 */
export function posizioneMercato(costo, mercato, soglia = 30) {
  const s = mercato.filter(Number.isFinite).sort((a, b) => a - b), n = s.length;
  if (!n || !Number.isFinite(costo)) return null;
  const menoCare = s.filter((x) => x < costo - 0.5).length;
  const piuCare = s.filter((x) => x > costo + 0.5).length;
  const quota = menoCare / n, min = s[0], meta = mediana(s);
  // oltre il 90% la coda è fatta di poche offerte fuori scala: la barra si ferma lì
  const t1 = s[Math.floor((n - 1) / 3)], t2 = s[Math.floor(((n - 1) * 2) / 3)];
  const max = Math.max(s[Math.floor((n - 1) * 0.9)], min + 1);
  const pct = (x) => Math.min(100, Math.max(0, ((x - min) / (max - min)) * 100));
  const risparmio = Math.max(0, costo - min);
  const livello = risparmio < soglia ? "ottima" : quota <= 1 / 3 ? "buona" : quota <= 2 / 3 ? "media" : "cara";
  return { n, menoCare, piuCare, quota, min, meta, max, risparmio, controMeta: costo - meta, livello,
    barra: { io: pct(costo), meta: pct(meta), t1: pct(t1), t2: pct(t2) }, fuoriScala: costo > max };
}

/** Da cosa dipende la differenza con la più economica: prezzo dell'energia, costi fissi o tutti e due. */
export function causaDifferenza(io, best, forn) {
  if (io.prezzo == null || best.prezzo == null) return null;
  const dp = (io.prezzo - best.prezzo) * io.consumo, df = io.fissa - best.fissa, tot = Math.abs(dp) + Math.abs(df);
  if (dp + df <= 1 || tot < 1) return null;
  const nome = forn === "GAS" ? "il prezzo del gas" : "il prezzo della luce";
  if (dp > 0 && df > 0) return dp > df * 3 ? nome : df > dp * 3 ? "la quota fissa" : `${nome} e la quota fissa`;
  return dp > 0 ? nome : "la quota fissa";
}
export { mediana };
