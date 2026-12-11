// Cómo se escriben los importes, las fechas y los totales del Control.
const fmt = (min: number) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: min, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions);
export const n0 = fmt(0);
const n2 = fmt(2);

/** A céntimos. El pelín de más evita que 721,855 salga 721,85 o 721,86 según el orden en que se haya sumado. */
const centimos = (v: number) => Math.round(v * 100 + 1e-6) / 100;
/** «1.829 €» si es redondo y «1.352,79 €» si no. */
export const eur = (v: number) => { const r = centimos(v); return `${Number.isInteger(r) ? n0.format(r) : n2.format(r)} €`; };
export const eur2 = (v: number | null) => (v == null ? '–' : n2.format(centimos(v)));
export const pct = (v: number | null) => (v == null ? '–' : `${Math.round(v * 100)} %`);
export const cuantos = (n: number, uno: string, varios: string) => `${n0.format(n)} ${n === 1 ? uno : varios}`;

const fecha = (f: string, o: Intl.DateTimeFormatOptions) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', o);
export const dia = (f: string) => fecha(f, { day: 'numeric', month: 'short' });
/** «2026-11» → «Noviembre 2026» */
export const mesLargo = (m: string) => { const s = fecha(`${m}-01`, { month: 'long', year: 'numeric' }).replace(' de ', ' '); return s[0].toUpperCase() + s.slice(1); };
export const mesCorto = (m: string) => fecha(`${m}-01`, { month: 'short' }).replace('.', '');
export const masMes = (m: string, k: number) => { const [a, b] = m.split('-').map(Number); return new Date(Date.UTC(a, b - 1 + k, 1)).toISOString().slice(0, 7); };

export const htmlKpis = (ks: [titulo: string, valor: string, nota?: string][]) =>
  ks.map(([t, v, n]) => `<div><dt>${t}</dt><dd>${v}${n ? `<small>${n}</small>` : ''}</dd></div>`).join('');
