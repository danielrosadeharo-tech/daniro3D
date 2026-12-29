// Control de encargos (pestaña «Control» del panel): tipos, cuentas y búsqueda. Sin Firebase ni DOM, para poder probarlo suelto.
// Las cuentas son las mismas que las del Excel original: coste = filamento + luz (+ otros gastos); beneficio = precio − coste.

export const CANALES = ['Vinted', 'Wallapop', 'Web', 'En mano', 'Otro'] as const;
export type Estado = 'vendido' | 'pendiente';
/** Precio del filamento (€/kg), de la luz (€/kWh) y potencia de la impresora (W). */
export type Tarifa = { kg: number; kwh: number; w: number };
export const TARIFA: Tarifa = { kg: 10, kwh: 0.15, w: 150 };

export type Linea = { clave: string | null; nombre: string; n: number };
export type Encargo = {
  id: string;
  nombre: string;
  nota: string | null;
  piezas: Linea[];
  tipo: string; // slug de la categoría de la web
  estado: Estado;
  fecha: string; // AAAA-MM-DD. Al marcarlo como vendido pasa a ser el día de la venta
  entrega: string | null;
  peso: number | null; // gramos, de todo el encargo
  horas: number | null;
  otros: number | null;
  precio: number | null;
  canal: string;
  pagado?: boolean; // sin el dato (encargos de antes): pagado si está completado
  pagadoEl?: string | null; // AAAA-MM-DD en que se marcó pagado
  impreso?: boolean; // sin el dato (encargos de antes): impreso si está completado
  tarifa: Tarifa; // se guarda con el encargo: cambiar los ajustes no toca los anteriores
  pedido: string | null; // id del pedido o encargo de la web del que viene
  creado: number;
};
export type DatosPieza = { peso?: number | null; horas?: number | null; nombre?: string; precio?: number | null; tipo?: string };
export type Ajustes = { tarifa: Tarifa; piezas: Record<string, DatosPieza> };

/** Una cosa que se puede elegir al apuntar: un producto de la web (en un tamaño) o una pieza propia recordada. */
export type Opcion = { clave: string; nombre: string; precio: number | null; tipo: string; img: string; busca: string; peso: number | null; horas: number | null; propia: boolean };

export const hoy = () => new Date().toLocaleDateString('en-CA');
export const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const aSlug = (s: string) => normal(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---- Cuentas ----
type ParaCoste = Pick<Encargo, 'peso' | 'horas' | 'otros' | 'tarifa'>;
export const costeFilamento = (e: ParaCoste) => ((e.peso ?? 0) / 1000) * e.tarifa.kg;
export const costeLuz = (e: ParaCoste) => (e.horas ?? 0) * (e.tarifa.w / 1000) * e.tarifa.kwh;
export const coste = (e: ParaCoste): number | null =>
  e.peso == null && e.horas == null && !e.otros ? null : costeFilamento(e) + costeLuz(e) + (e.otros ?? 0);
export const beneficio = (e: ParaCoste & Pick<Encargo, 'precio'>): number | null => {
  const c = coste(e);
  return e.precio == null || c == null ? null : e.precio - c;
};

export type Resumen = { n: number; ingresos: number; costes: number; beneficio: number; horas: number; margen: number | null; porHora: number | null };
export function resumir(es: Encargo[]): Resumen {
  let ingresos = 0, costes = 0, ben = 0, horas = 0;
  for (const e of es) { ingresos += e.precio ?? 0; costes += coste(e) ?? 0; ben += beneficio(e) ?? 0; horas += e.horas ?? 0; }
  return { n: es.length, ingresos, costes, beneficio: ben, horas, margen: ingresos ? ben / ingresos : null, porHora: horas ? ben / horas : null };
}
/** Lo que cuenta en los números: lo completado (en el día que se completó) y lo pagado aunque siga pendiente (en el día que se pagó). */
export const vendidos = (es: Encargo[]) =>
  es.filter((e) => e.estado === 'vendido' || e.pagado === true).map((e) => (e.estado === 'vendido' ? e : { ...e, fecha: e.pagadoEl ?? e.fecha }));
export const sinCobrar = (es: Encargo[]) => es.filter((e) => e.estado === 'pendiente');
export const estaPagado = (e: Pick<Encargo, 'pagado' | 'estado'>) => e.pagado ?? e.estado === 'vendido';
export const estaImpreso = (e: Pick<Encargo, 'impreso' | 'estado'>) => e.impreso ?? e.estado === 'vendido';
export const sinPagar = (es: Encargo[]) => es.filter((e) => !estaPagado(e));
export function agrupar(es: Encargo[], clave: (e: Encargo) => string): [string, Resumen][] {
  const m = new Map<string, Encargo[]>();
  for (const e of es) { const k = clave(e); (m.get(k) ?? m.set(k, []).get(k)!).push(e); }
  return [...m].map(([k, v]) => [k, resumir(v)]);
}

/** Pendientes primero (el que antes hay que entregar, arriba) y luego lo vendido, de lo más nuevo a lo más viejo. */
export const ordenar = (es: Encargo[]) => [...es].sort((a, b) => {
  if (a.estado !== b.estado) return a.estado === 'pendiente' ? -1 : 1;
  if (a.estado === 'pendiente') return (a.entrega ?? '9999').localeCompare(b.entrega ?? '9999') || a.creado - b.creado; // sin fecha de entrega, al final
  return b.fecha.localeCompare(a.fecha) || b.creado - a.creado;
});

// ---- Números escritos a mano ----
/** «1.200», «12,5», «12.5» y sumas o multiplicaciones sencillas como «24*7» o «3x20». null si está vacío; NaN si no se entiende. */
export function leerNumero(txt: string): number | null {
  const t = txt.replace(/[€\s=]/g, '').replace(/[x×]/gi, '*');
  if (!t) return null;
  const uno = (s: string) => {
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
    return /^\d*[.,]?\d+$|^\d+[.,]$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  };
  const v = t.split('+').reduce((suma, p) => suma + p.split('*').reduce((prod, s) => prod * uno(s), 1), 0);
  return Math.round(v * 1000) / 1000;
}
export const escribirNumero = (v: number | null | undefined) => (v == null ? '' : String(Math.round(v * 1000) / 1000).replace('.', ','));

// ---- Piezas ----
/** Categoría de la web a partir del nombre escrito a mano. */
export function tipoPorNombre(nombre: string): string {
  const n = normal(nombre);
  if (/\blegos?\b|\bladrillos?\b/.test(n)) return 'legos';
  if (/\bcopas?\b|\bchampions\b|\bbalon\b|\btrofeo|\bcoupe\b/.test(n)) return 'copas';
  if (/\bfunkos?\b|\bcompi\b/.test(n)) return 'funkos';
  if (/\btarjetas?\b|\bnfc\b|\bqr\b/.test(n)) return 'tarjetas';
  if (/\bbolas?\b/.test(n)) return 'bolas';
  if (/\brelieve\b|\bpeanas?\b/.test(n)) return 'relieve';
  if (/\baviario\b|\bcajoneras?\b/.test(n)) return 'cajoneras';
  if (/\bllaveros?\b/.test(n)) return 'llaveros';
  if (/\bposavasos\b/.test(n)) return 'posavasos';
  if (/\bazucar\b|\bsacarina\b|\bhosteleria\b/.test(n)) return 'bares';
  return 'otros';
}

type Producto = { slug: string; nombre: string; categoria: string; ejemplo?: boolean; etiquetas?: string[]; precio?: { tipo: string; importe?: number }; variantes?: { nombre: string; precio: number | null }[] };
export const claveDe = (slug: string, variante?: string) => (variante ? `${slug}|${variante}` : slug);

/** Todo lo que se puede elegir: cada producto de la web en cada tamaño, y las piezas propias que se han recordado. */
export function opciones(productos: Producto[], piezas: Ajustes['piezas'], img: (p: any) => string, nombreCat: (s: string) => string): Opcion[] {
  const out: Opcion[] = [];
  for (const p of productos) {
    if (p.ejemplo) continue;
    const base = p.precio && p.precio.tipo !== 'consultar' ? p.precio.importe ?? null : null;
    const vs = p.variantes?.length ? p.variantes : [null];
    for (const v of vs) {
      const clave = claveDe(p.slug, v?.nombre);
      // Si la pieza no tenía tamaños cuando se apuntó su peso, vale para el primero
      const d = v && v === vs[0] ? { ...piezas[p.slug], ...piezas[clave] } : piezas[clave];
      out.push({
        clave, nombre: v ? `${p.nombre} · ${v.nombre}` : p.nombre, precio: v ? v.precio : base, tipo: p.categoria, img: img(p), propia: false,
        busca: normal(`${p.nombre} ${v?.nombre ?? ''} ${v?.nombre.replace(/\s/g, '') ?? ''} ${nombreCat(p.categoria)} ${(p.etiquetas ?? []).join(' ')}`),
        peso: d?.peso ?? null, horas: d?.horas ?? null,
      });
    }
  }
  for (const [clave, d] of Object.entries(piezas)) {
    if (!clave.startsWith('propia|') || !d?.nombre) continue;
    out.push({ clave, nombre: d.nombre, precio: d.precio ?? null, tipo: d.tipo ?? 'otros', img: '', propia: true, busca: normal(`${d.nombre} ${nombreCat(d.tipo ?? 'otros')}`), peso: d.peso ?? null, horas: d.horas ?? null });
  }
  return out;
}

/** Busca por trozos de palabra en cualquier orden («marq 30»). Sin texto, lo que más se ha vendido. */
export function buscar(ops: Opcion[], texto: string, usos: Map<string, number>): Opcion[] {
  const ts = normal(texto).split(/[^a-z0-9]+/).filter(Boolean);
  const uso = (o: Opcion) => usos.get(o.clave) ?? 0;
  if (!ts.length) return [...ops].sort((a, b) => uso(b) - uso(a) || a.nombre.localeCompare(b.nombre, 'es'));
  const empieza = (o: Opcion) => ts.filter((t) => o.busca.split(/[^a-z0-9]+/).some((w) => w.startsWith(t))).length;
  return ops.filter((o) => ts.every((t) => o.busca.includes(t)))
    .sort((a, b) => empieza(b) - empieza(a) || uso(b) - uso(a) || a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
}

/** Nombre del encargo a partir de sus piezas: «3 × Trofeo Piston Cup · 20 cm, Copa de África · 25 cm». */
export const nombreLineas = (ls: Linea[]) => ls.map((l) => (l.n > 1 ? `${l.n} × ${l.nombre}` : l.nombre)).join(', ');

// ---- Excel ----
const COLUMNAS: [keyof Encargo, RegExp][] = [
  ['fecha', /^fecha/], ['nombre', /^encargo/], ['estado', /^estado/], ['peso', /^peso/], ['horas', /^horas/], ['precio', /^precio/],
  ['canal', /^vendido en/], ['otros', /^otros gastos/], ['entrega', /^para cuando/], ['nota', /^nota/], ['tipo', /^tipo/], ['pagado', /^pagado/], ['impreso', /^impreso/],
];
/** «Sí» o «No» de una columna del Excel; si no está la columna, sí cuando está completado. */
const siNo = (v: unknown, falta: boolean, estado: Estado) => (falta ? estado === 'vendido' : /^(si|s|x|1|true)$/.test(normal(String(v ?? '')).trim()));
const aFecha = (v: unknown): string | null => {
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
  const m = String(v ?? '').match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(String(v ?? '')) ? String(v).slice(0, 10) : null;
};

/** Convierte las filas de la hoja «Encargos» en encargos. Vale para el Excel original y para el que baja el panel. */
export function desdeExcel(filas: unknown[][], tarifa: Tarifa, cats: { slug: string; nombre: string }[]): Omit<Encargo, 'id'>[] {
  const cab = filas.findIndex((f) => { const t = (f ?? []).map((c) => normal(String(c ?? '')).trim()); return t.some((x) => /^encargo/.test(x)) && t.some((x) => /^estado/.test(x)); });
  if (cab < 0) throw new Error('No encuentro la fila de títulos (Fecha, Encargo, Estado…). ¿Es la hoja «Encargos»?');
  const col: Partial<Record<keyof Encargo, number>> = {};
  filas[cab].forEach((c, i) => { const t = normal(String(c ?? '')).trim(); const k = COLUMNAS.find(([, re]) => re.test(t))?.[0]; if (k && col[k] == null) col[k] = i; });
  const num = (v: unknown) => { const n = typeof v === 'number' ? v : leerNumero(String(v ?? '')); return n == null || Number.isNaN(n) ? null : n; };
  const out: Omit<Encargo, 'id'>[] = [];
  filas.slice(cab + 1).forEach((f, i) => {
    const de = (k: keyof Encargo) => (col[k] == null ? null : f?.[col[k]!] ?? null);
    const nombre = String(de('nombre') ?? '').trim();
    if (!nombre) return;
    const estado: Estado = /^(vendido|completado)/.test(normal(String(de('estado') ?? ''))) ? 'vendido' : 'pendiente';
    const fecha = aFecha(de('fecha')) ?? hoy();
    const tipo = normal(String(de('tipo') ?? ''));
    const canal = String(de('canal') ?? '').trim();
    out.push({
      nombre, nota: String(de('nota') ?? '').trim() || null, piezas: [],
      tipo: cats.find((c) => normal(c.nombre) === tipo || c.slug === tipo)?.slug ?? tipoPorNombre(nombre),
      estado, fecha, pagado: siNo(de('pagado'), col.pagado == null, estado), impreso: siNo(de('impreso'), col.impreso == null, estado),
      // En los pendientes del Excel original la fecha es la de entrega
      entrega: aFecha(de('entrega')) ?? (estado === 'pendiente' && col.entrega == null ? fecha : null),
      peso: num(de('peso')), horas: num(de('horas')), otros: num(de('otros')), precio: num(de('precio')) || null,
      canal: (CANALES as readonly string[]).includes(canal) ? canal : 'Otro', tarifa: { ...tarifa }, pedido: null, creado: Date.now() + i,
    });
  });
  return out;
}

export function aExcel(es: Encargo[], nombreCat: (s: string) => string): Celda[][] {
  const t = (v: string): Celda => ({ v, s: 'cab' });
  const r2 = (n: number | null) => (n == null ? null : Math.round(n * 10000) / 10000);
  return [
    ['Fecha', 'Encargo / Cliente', 'Estado', 'Impreso', 'Pagado', 'Peso filamento (g)', 'Horas impresión', 'Coste filamento (€)', 'Coste luz (€)', 'Otros gastos (€)', 'Coste total (€)', 'Precio (€)', 'Beneficio real (€)', 'Margen (%)', 'Vendido en', 'Para cuándo', 'Tipo', 'Nota'].map(t),
    ...[...es].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creado - b.creado).map((e): Celda[] => {
      const c = coste(e), b = beneficio(e);
      return [
        { v: e.fecha, s: 'fecha' }, { v: e.nombre }, { v: e.estado === 'vendido' ? 'Completado' : 'Pendiente' }, { v: estaImpreso(e) ? 'Sí' : 'No' }, { v: estaPagado(e) ? 'Sí' : 'No' }, { v: e.peso }, { v: e.horas },
        { v: e.peso == null ? null : r2(costeFilamento(e)), s: 'eur' }, { v: e.horas == null ? null : r2(costeLuz(e)), s: 'eur' }, { v: e.otros, s: 'eur' }, { v: r2(c), s: 'eur' },
        { v: e.precio, s: 'eur' }, { v: r2(b), s: 'eur' }, { v: b != null && e.precio ? r2(b / e.precio) : null, s: 'pct' },
        { v: e.canal }, { v: e.entrega, s: 'fecha' }, { v: nombreCat(e.tipo) }, { v: e.nota },
      ];
    }),
  ];
}
export type Celda = { v: string | number | null; s?: 'cab' | 'fecha' | 'eur' | 'pct' };
