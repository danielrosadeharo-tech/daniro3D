// Pestaña «Control» del panel: apuntar encargos, la lista que se edita como el Excel, y los números.
// Las cuentas están en lib/control.ts; lo que se guarda en Firestore, en lib/control-datos.ts; los números, en control-numeros.ts.
import { esc, lineaPersonalizada } from '../lib/estados';
import type { Almacen } from '../lib/control-datos';
import {
  CANALES, TARIFA, agrupar, aExcel, aSlug, beneficio, buscar, coste, desdeExcel, escribirNumero, hoy, leerNumero, nombreLineas, normal, opciones, ordenar, resumir, sinCobrar, sinPagar, estaPagado, estaImpreso, tipoPorNombre, vendidos,
  type Ajustes, type Celda, type DatosPieza, type Encargo, type Estado, type Opcion, type Tarifa,
} from '../lib/control';
import { cuantos, dia, eur, eur2, htmlKpis, mesLargo, n0, pct } from '../lib/control-textos';
import { crearNumeros } from './control-numeros';

type Deps = { root: HTMLElement; almacen: Almacen; cats: { slug: string; nombre: string }[]; mensajeError: (e: unknown) => string; alCambiar?: () => void };
/** Una pieza dentro de la ventana de apuntar. Los números van como texto hasta que se guardan. */
type LineaF = { clave: string | null; nombre: string; img: string; tipo: string; n: number; peso: string; horas: string; precio: number | null; abierta: boolean; recordar: boolean };
type Form = {
  id: string | null; lineas: LineaF[]; nombre: string; peso: string; horas: string; precio: string; precioTocado: boolean; canal: string; estado: Estado; pagado: boolean; impreso: boolean;
  fecha: string; entrega: string; otros: string; nota: string; tipo: string; tarifa: Tarifa; pedido: string | null; buscando: boolean;
};
const POR_PAGINA = 100;

export function conectarControl({ root, almacen, cats, mensajeError, alCambiar }: Deps) {
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const nombreCat = (s: string) => cats.find((c) => c.slug === s)?.nombre ?? s;
  let encargos: Encargo[] = [], cargado = false;
  let ajustes: Ajustes = { tarifa: { ...TARIFA }, piezas: {} };
  let productos: any[] = [], miniatura: (p: any) => string = () => '';
  let ops: Opcion[] = [], usos = new Map<string, number>();
  let vista = 'lista', filtro = 'todos', limite = POR_PAGINA;
  const ancha = matchMedia('(min-width: 1000px)');

  const fallo = (e: unknown) => { $('[data-ctl-error]').textContent = `No se pudo: ${mensajeError(e)}`; };
  const guardar = (id: string, datos: Partial<Encargo>) => almacen.guardar(id, datos).catch(fallo);
  const pintarNumeros = crearNumeros($('[data-ctl="numeros"]'), () => encargos, nombreCat);

  // ---- Aviso con «Deshacer» ----
  let reloj = 0, deshacer: (() => void) | null = null;
  function avisar(txt: string, alDeshacer?: () => void) {
    clearTimeout(reloj);
    deshacer = alDeshacer ?? null;
    $('[data-ctl-aviso-txt]').textContent = txt;
    $('[data-ctl-deshacer]').hidden = !deshacer;
    $('[data-ctl-aviso]').hidden = false;
    reloj = window.setTimeout(() => ($('[data-ctl-aviso]').hidden = true), 7000);
  }
  $('[data-ctl-deshacer]').addEventListener('click', () => { deshacer?.(); $('[data-ctl-aviso]').hidden = true; });

  // ---- Datos ----
  function recalcularOpciones() {
    ops = opciones(productos, ajustes.piezas, miniatura, nombreCat);
    usos = new Map();
    for (const e of encargos) for (const l of e.piezas ?? []) if (l.clave) usos.set(l.clave, (usos.get(l.clave) ?? 0) + l.n);
  }
  function empezar(): (() => void)[] {
    return [
      almacen.escuchar((es) => { encargos = es; cargado = true; recalcularOpciones(); pintar(); alCambiar?.(); }, fallo),
      almacen.escucharAjustes((a) => {
        ajustes = { tarifa: { ...TARIFA, ...a.tarifa }, piezas: a.piezas ?? {} };
        recalcularOpciones();
        if (dlgPz.open) pintarCuantasPiezas();
      }, fallo),
    ];
  }

  // ---- Buscador de piezas (en la lista, al apuntar y al añadir otra pieza) ----
  let nBuscador = 0;
  function conectarBuscador(input: HTMLInputElement, lista: HTMLElement, flota: boolean, elegir: (o: Opcion | null, texto: string) => void) {
    const idl = `ctl-ops-${++nBuscador}`;
    let res: (Opcion | null)[] = [], activo = 0;
    lista.id = idl; lista.setAttribute('role', 'listbox'); lista.setAttribute('aria-label', 'Piezas');
    for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': idl, 'aria-expanded': 'false' })) input.setAttribute(k, v);
    const marcar = (i: number, ver = true) => {
      activo = Math.max(0, Math.min(res.length - 1, i));
      [...lista.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === activo)));
      input.setAttribute('aria-activedescendant', `${idl}-${activo}`);
      if (ver) lista.children[activo]?.scrollIntoView({ block: 'nearest' });
    };
    const cerrar = () => { if (flota) { lista.hidden = true; input.setAttribute('aria-expanded', 'false'); } };
    const pintarOps = () => {
      const q = input.value.trim();
      res = [...buscar(ops, q, usos).slice(0, q || flota ? 8 : 40), null];
      lista.innerHTML = res.map((o, i) => {
        if (!o) return `<li class="ctl-op ctl-op--mano" role="option" id="${idl}-${i}" data-i="${i}"><span class="ctl-hueco" aria-hidden="true">+</span><span><b>No está en la web</b><small>${q ? `Apuntar «${esc(q)}» a mano` : 'Apuntar a mano'}</small></span></li>`;
        const sin = o.peso == null || o.horas == null;
        const datos = [o.precio == null ? 'sin precio' : eur(o.precio), ...(sin ? [] : [`${n0.format(o.peso!)} g`, `${n0.format(o.horas!)} h`])].join(' · ');
        return `<li class="ctl-op" role="option" id="${idl}-${i}" data-i="${i}">${foto(o.img)}<span><b>${esc(o.nombre)}</b><small>${datos}${sin ? ' · <span class="ctl-falta">falta peso y horas</span>' : ''}</small></span></li>`;
      }).join('');
      lista.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      marcar(0, false);
    };
    const usar = (i: number) => { const o = res[i], t = input.value.trim(); cerrar(); elegir(o ?? null, t); };
    input.addEventListener('input', pintarOps);
    input.addEventListener('focus', pintarOps);
    if (flota) input.addEventListener('blur', cerrar);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (lista.hidden) pintarOps(); else marcar(activo + (e.key === 'ArrowDown' ? 1 : -1)); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!lista.hidden && res.length) usar(activo); }
      else if (e.key === 'Escape' && flota && !lista.hidden) { e.preventDefault(); input.value = ''; cerrar(); }
    });
    lista.addEventListener('mousedown', (e) => e.preventDefault()); // no quitar el foco del cuadro antes del clic
    lista.addEventListener('click', (e) => { const li = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); if (li) usar(Number(li.dataset.i)); });
    if (!flota) pintarOps();
  }
  const foto = (src: string) => (src ? `<img src="${esc(src)}" alt="" loading="lazy">` : '<span class="ctl-hueco"></span>');

  const lineaDe = (o: Opcion): LineaF => ({ clave: o.clave, nombre: o.nombre, img: o.img, tipo: o.tipo, n: 1, peso: escribirNumero(o.peso), horas: escribirNumero(o.horas), precio: o.precio, abierta: o.peso == null || o.horas == null, recordar: false });
  const lineaAMano = (nombre: string): LineaF => ({ clave: null, nombre, img: '', tipo: '', n: 1, peso: '', horas: '', precio: null, abierta: true, recordar: false });

  // ---- Ventana de apuntar y editar ----
  const dlg = $<HTMLDialogElement>('[data-ctl-dlg]');
  const cuerpo = $('[data-ctl-cuerpo]');
  let f: Form;
  let ultimoCanal = 'Vinted';
  try { ultimoCanal = localStorage.getItem('daniro-ctl-canal') || ultimoCanal; } catch { /* sin almacenamiento */ }

  const formNuevo = (datos: Partial<Form> = {}): Form => ({
    id: null, lineas: [], nombre: '', peso: '', horas: '', precio: '', precioTocado: false, canal: ultimoCanal, estado: 'pendiente', pagado: false, impreso: false, fecha: hoy(), entrega: '', otros: '', nota: '', tipo: '',
    tarifa: ajustes.tarifa, pedido: null, buscando: false, ...datos,
  });
  const sumaPrecio = () => (f.lineas.length && f.lineas.every((l) => l.precio != null) ? f.lineas.reduce((s, l) => s + l.precio! * l.n, 0) : null);

  function abrir(nuevo: Form, foco?: string) {
    f = nuevo;
    if (!f.id && !f.precioTocado) f.precio = escribirNumero(sumaPrecio());
    $('[data-ctl-form-error]').textContent = '';
    $('[data-ctl-titulo]').textContent = f.id ? 'Editar encargo' : 'Nuevo encargo';
    pintarForm();
    if (!dlg.open) dlg.showModal();
    cuerpo.scrollTop = 0;
    enfocar(foco);
  }
  /** Lleva el foco a lo primero que falta. Si no falta nada, al botón de guardar (así no salta el teclado en el móvil). */
  function enfocar(foco?: string) {
    const el = foco ? cuerpo.querySelector<HTMLElement>(foco)
      : f.buscando || (!f.id && !f.lineas.length) ? cuerpo.querySelector<HTMLElement>('[data-ctl-buscar2]')
      : [...cuerpo.querySelectorAll<HTMLInputElement>('[data-l="nombre"], [data-l="peso"], [data-l="horas"], [data-f="precio"]')].find((i) => !i.value);
    (el ?? $('[data-ctl-pie] [type="submit"]')).focus();
  }
  function elegirPieza(o: Opcion | null, texto: string) {
    f.lineas.push(o ? lineaDe(o) : lineaAMano(texto ? texto[0].toUpperCase() + texto.slice(1) : ''));
    f.buscando = false;
    if (!f.precioTocado) f.precio = escribirNumero(sumaPrecio());
    pintarForm();
    enfocar();
  }

  const radios = (campo: 'canal' | 'estado' | 'pagado' | 'impreso', lista: [string, string][], titulo: string) =>
    `<fieldset><legend>${titulo}</legend><div class="ctl-chips">${lista.map(([v, t]) => `<label class="ctl-chip"><input type="radio" name="${campo}" value="${esc(v)}" ${String(f[campo]) === v ? 'checked' : ''}>${esc(t)}</label>`).join('')}</div></fieldset>`;
  const campoF = (k: string, etiqueta: string, valor: string, extra = 'inputmode="decimal"') => `<label>${etiqueta}<input class="input" data-f="${k}" value="${esc(valor)}" autocomplete="off" ${extra}></label>`;

  function htmlLinea(l: LineaF, i: number) {
    const guardada = ops.find((o) => o.clave === l.clave);
    const nota = l.abierta
      ? (guardada?.peso == null || guardada.horas == null ? 'La primera vez pon el peso y las horas. Se quedan guardados.' : 'El cambio se queda guardado para la próxima.')
      : `${l.peso || '–'} g · ${l.horas || '–'} h · <button type="button" data-a="abrir">Cambiar</button>`;
    const deUna = l.n > 1 ? ' (de una)' : '';
    const cantidad = `<div class="ctl-cant"><button type="button" data-a="menos" aria-label="Una menos">−</button><span aria-live="polite">${l.n}</span><button type="button" data-a="mas" aria-label="Una más">+</button></div>`;
    return `<div class="ctl-linea" data-i="${i}">
      ${l.clave ? `${foto(l.img)}<div class="ctl-linea__txt"><b>${esc(l.nombre)}</b><small>${nota}</small></div>${cantidad}`
        : `<label class="ctl-linea__ancho">Encargo<input class="input" data-l="nombre" value="${esc(l.nombre)}" autocomplete="off"></label><b class="ctl-linea__cant">Cantidad</b>${cantidad}`}
      ${l.abierta ? `<div class="ctl-linea__datos"><div class="ctl-g2"><label>Peso g${deUna}<input class="input" data-l="peso" inputmode="decimal" autocomplete="off" value="${esc(l.peso)}"></label><label>Horas${deUna}<input class="input" data-l="horas" inputmode="decimal" autocomplete="off" value="${esc(l.horas)}"></label></div>
        ${l.clave ? '' : `<label class="ctl-check"><input type="checkbox" data-l="recordar" ${l.recordar ? 'checked' : ''}>Recordar para la próxima</label>`}</div>` : ''}
      ${f.lineas.length > 1 ? '<button type="button" class="ctl-enlace ctl-linea__quitar" data-a="quitar">Quitar esta pieza</button>' : ''}
    </div>`;
  }

  function pintarForm() {
    const buscando = f.buscando || (!f.id && !f.lineas.length);
    $('[data-ctl-pie]').hidden = buscando;
    if (buscando) {
      cuerpo.innerHTML = `<input class="input" type="text" placeholder="Busca la pieza o escribe" aria-label="Busca la pieza o escribe" autocomplete="off" data-ctl-buscar2><ul class="ctl-ops" data-ctl-ops2></ul>${f.lineas.length ? '<button type="button" class="ctl-enlace" data-a="volver">Volver sin añadir</button>' : ''}`;
      conectarBuscador(cuerpo.querySelector('[data-ctl-buscar2]')!, cuerpo.querySelector('[data-ctl-ops2]')!, false, elegirPieza);
      return;
    }
    const deTodo = f.lineas.length > 1 || f.lineas[0]?.n > 1;
    const mas = cuerpo.querySelector<HTMLDetailsElement>('.ctl-mas')?.open || Boolean(f.id || f.otros || f.nota);
    cuerpo.innerHTML = `
      ${f.id ? `${campoF('nombre', 'Encargo', f.nombre, '')}<div class="ctl-g3">${campoF('precio', 'Precio €', f.precio)}${campoF('peso', 'Peso g', f.peso)}${campoF('horas', 'Horas', f.horas)}</div>`
        : `<div class="ctl-lineas">${f.lineas.map(htmlLinea).join('')}<button type="button" class="ctl-enlace" data-a="otra">+ Añadir otra pieza</button></div>${campoF('precio', deTodo ? 'Precio de todo €' : 'Precio €', f.precio)}`}
      ${radios('canal', CANALES.map((c) => [c, c]), 'Vendido en')}
      ${radios('estado', [['pendiente', 'Pendiente'], ['vendido', 'Completado']], 'Estado')}
      <div class="ctl-g2">${radios('impreso', [['false', 'No'], ['true', 'Sí']], 'Impreso')}${radios('pagado', [['false', 'No'], ['true', 'Sí']], 'Pagado')}</div>
      ${f.estado === 'pendiente' ? campoF('entrega', 'Para cuándo (si lo sabes)', f.entrega, 'type="date"') : campoF('fecha', 'Día que se completó', f.fecha, 'type="date"')}
      <details class="ctl-mas" ${mas ? 'open' : ''}><summary>Cliente, notas y otros gastos</summary><div>
        ${campoF('nota', 'Cliente o nota', f.nota, 'maxlength="500"')}
        <div class="ctl-g2">${campoF('otros', 'Otros gastos €', f.otros, 'inputmode="decimal" placeholder="Caja, envío…"')}
        <label>Tipo<select class="select" data-f="tipo">${[...(f.id ? [] : [['', 'El de la pieza']]), ...cats.map((c) => [c.slug, c.nombre])].map(([v, t]) => `<option value="${esc(v)}" ${v === f.tipo ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div>
      </div></details>
      ${f.id ? '<button type="button" class="ctl-enlace ctl-borrar" data-a="borrar">Borrar este encargo</button>' : ''}`;
    pintarCuenta();
  }

  /** Peso y horas totales de la ventana. null si a alguna pieza le falta el dato. */
  function totales() {
    if (f.id) return { peso: leerNumero(f.peso), horas: leerNumero(f.horas) };
    const suma = (k: 'peso' | 'horas') => f.lineas.reduce<number | null>((s, l) => { const v = leerNumero(l[k]); return s == null || v == null ? null : s + v * l.n; }, 0);
    return { peso: suma('peso'), horas: suma('horas') };
  }
  function pintarCuenta() {
    const x = { ...totales(), otros: leerNumero(f.otros), precio: leerNumero(f.precio), tarifa: f.tarifa };
    const b = beneficio(x), c = coste(x), mal = [x.peso, x.horas, x.otros, x.precio].some((v) => Number.isNaN(v));
    $('[data-ctl-cuenta]').innerHTML = mal ? '<span>Hay un número que no entiendo.</span>' : `<span>Coste <b>${c == null ? '–' : `${eur2(c)} €`}</b></span><span>Beneficio <b>${b == null ? '–' : `${eur2(b)} €`}</b></span>`;
  }

  cuerpo.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.name === 'canal') { f.canal = el.value; return; }
    if (el.name === 'pagado') { f.pagado = el.value === 'true'; return; }
    if (el.name === 'impreso') { f.impreso = el.value === 'true'; return; }
    if (el.name === 'estado') {
      f.estado = el.value as Estado;
      if (f.estado === 'vendido') { f.impreso = true; f.pagado = true; } // completado = impreso y pagado
      if (f.estado === 'vendido' && f.id && encargos.find((x) => x.id === f.id)?.estado === 'pendiente') f.fecha = hoy();
      pintarForm();
      cuerpo.querySelector<HTMLElement>(`[name="estado"][value="${f.estado}"]`)?.focus();
      return;
    }
    const k = el.dataset.f, lk = el.dataset.l;
    if (k) { (f as any)[k] = el.value; if (k === 'precio') f.precioTocado = true; }
    if (lk) { const l = f.lineas[Number(el.closest<HTMLElement>('[data-i]')!.dataset.i)]; if (lk === 'recordar') l.recordar = el.checked; else (l as any)[lk] = el.value; }
    if (el.inputMode === 'decimal') validar(el);
    pintarCuenta();
  });
  /** Marca la casilla si lo escrito no es un número. Devuelve false en ese caso. */
  function validar(el: HTMLInputElement) {
    const bien = !Number.isNaN(leerNumero(el.value));
    if (bien) el.removeAttribute('aria-invalid'); else el.setAttribute('aria-invalid', 'true');
    return bien;
  }
  cuerpo.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!b) return;
    const i = Number(b.closest<HTMLElement>('[data-i]')?.dataset.i ?? -1), l = f.lineas[i], a = b.dataset.a!;
    if (a === 'borrar') { borrar(f.id!); return; }
    if (a === 'otra') f.buscando = true;
    if (a === 'volver') f.buscando = false;
    if (a === 'abrir') l.abierta = true;
    if (a === 'mas') l.n = Math.min(999, l.n + 1);
    if (a === 'menos') l.n = Math.max(1, l.n - 1);
    if (a === 'quitar') f.lineas.splice(i, 1);
    if (['mas', 'menos', 'quitar'].includes(a) && !f.precioTocado) f.precio = escribirNumero(sumaPrecio());
    pintarForm();
    if (a === 'otra') enfocar();
    else if (a === 'abrir') { const p = cuerpo.querySelector<HTMLInputElement>(`[data-i="${i}"] [data-l="peso"]`)!; p.focus(); p.select(); }
    else if (a === 'mas' || a === 'menos') cuerpo.querySelector<HTMLElement>(`[data-i="${i}"] [data-a="${a}"]`)?.focus();
  });

  $('[data-ctl-form]').addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('[data-ctl-form-error]'); err.textContent = '';
    const mal = cuerpo.querySelector<HTMLInputElement>('[aria-invalid="true"]');
    if (mal) { err.textContent = 'Hay un número que no entiendo. Escribe solo la cifra, por ejemplo 12,5.'; mal.focus(); return; }
    if (f.id ? !f.nombre.trim() : f.lineas.some((l) => !l.nombre.trim())) {
      err.textContent = 'Falta el nombre del encargo.';
      [...cuerpo.querySelectorAll<HTMLInputElement>('[data-f="nombre"], [data-l="nombre"]')].find((x) => !x.value.trim())?.focus();
      return;
    }
    const previo = f.id ? encargos.find((x) => x.id === f.id) : undefined;
    const pagadoEl = !f.pagado ? null : previo && estaPagado(previo) ? previo.pagadoEl ?? null : hoy();
    const comun = {
      ...totales(), precio: leerNumero(f.precio), otros: leerNumero(f.otros), canal: f.canal, estado: f.estado, pagado: f.pagado, pagadoEl, impreso: f.impreso, nota: f.nota.trim() || null,
      entrega: f.entrega || null, fecha: f.fecha || hoy(),
    };
    dlg.close();
    if (f.id) {
      const antes = encargos.find((x) => x.id === f.id);
      if (antes) aprender(antes, comun);
      guardar(f.id, { ...comun, nombre: f.nombre.trim(), tipo: f.tipo });
      avisar('Cambios guardados', antes && (() => guardar(antes.id, antes)));
      return;
    }
    // Lo que se ha puesto o cambiado de cada pieza se queda guardado para la próxima
    const recordadas: Record<string, DatosPieza> = {};
    for (const l of f.lineas) {
      const peso = leerNumero(l.peso), horas = leerNumero(l.horas);
      if (l.clave) {
        const o = ops.find((x) => x.clave === l.clave);
        if (o && (peso !== o.peso || horas !== o.horas)) recordadas[l.clave] = { ...ajustes.piezas[l.clave], peso, horas };
      } else if (l.recordar) {
        const unica = f.lineas.length === 1 && comun.precio != null;
        l.clave = `propia|${aSlug(l.nombre)}`;
        recordadas[l.clave] = { nombre: l.nombre.trim(), peso, horas, precio: unica ? Math.round((comun.precio! / l.n) * 100) / 100 : null, tipo: f.tipo || tipoPorNombre(l.nombre) };
      }
    }
    if (Object.keys(recordadas).length) almacen.guardarPiezas(recordadas).catch(fallo);
    const piezas = f.lineas.map((l) => ({ clave: l.clave, nombre: l.nombre.trim(), n: l.n }));
    ultimoCanal = f.canal;
    try { localStorage.setItem('daniro-ctl-canal', f.canal); } catch { /* sin almacenamiento */ }
    const id = almacen.nuevoId();
    guardar(id, { ...comun, nombre: nombreLineas(piezas), piezas, tipo: f.tipo || f.lineas[0].tipo || tipoPorNombre(f.lineas[0].nombre), tarifa: { ...ajustes.tarifa }, pedido: f.pedido, creado: Date.now() });
    avisar(`Apuntado: ${nombreLineas(piezas)}`, () => almacen.borrar(id).catch(fallo));
  });

  /** Si el encargo es de una sola pieza de la web que no tenía peso u horas, se le guardan. */
  function aprender(e: Encargo, datos: Partial<Encargo>) {
    const l = e.piezas?.length === 1 ? e.piezas[0] : null;
    if (!l?.clave) return;
    const p = ajustes.piezas[l.clave] ?? {}, nuevo: DatosPieza = {};
    for (const k of ['peso', 'horas'] as const) if (p[k] == null && datos[k] != null) nuevo[k] = Math.round((datos[k]! / l.n) * 100) / 100;
    if (Object.keys(nuevo).length) almacen.guardarPiezas({ [l.clave]: { ...p, ...nuevo } }).catch(fallo);
  }
  function editar(id: string, foco?: string) {
    const e = encargos.find((x) => x.id === id);
    if (!e) return;
    abrir(formNuevo({
      id, nombre: e.nombre, peso: escribirNumero(e.peso), horas: escribirNumero(e.horas), precio: escribirNumero(e.precio), precioTocado: true, canal: e.canal, estado: e.estado, pagado: estaPagado(e), impreso: estaImpreso(e),
      fecha: e.fecha, entrega: e.entrega ?? '', otros: escribirNumero(e.otros), nota: e.nota ?? '', tipo: e.tipo, tarifa: e.tarifa, pedido: e.pedido,
    }), foco);
  }
  function borrar(id: string) {
    const e = encargos.find((x) => x.id === id);
    if (!e) return;
    dlg.close();
    almacen.borrar(id).catch(fallo);
    avisar(`Borrado: ${e.nombre}`, () => guardar(id, e));
  }
  function marcarVendido(id: string) {
    const e = encargos.find((x) => x.id === id);
    if (!e) return;
    // Completado = impreso y pagado (si ya estaba pagado, se queda el día en que se pagó)
    guardar(id, { estado: 'vendido', fecha: hoy(), impreso: true, pagado: true, pagadoEl: estaPagado(e) ? e.pagadoEl ?? null : hoy() });
    avisar(`Completado: ${e.nombre}`, () => guardar(id, { estado: e.estado, fecha: e.fecha, impreso: estaImpreso(e), pagado: estaPagado(e), pagadoEl: e.pagadoEl ?? null }));
  }

  function marcarImpreso(id: string, impreso: boolean) {
    const e = encargos.find((x) => x.id === id);
    if (!e) return;
    const antes = estaImpreso(e);
    guardar(id, { impreso });
    avisar(`${impreso ? 'Impreso' : 'Sin imprimir'}: ${e.nombre}`, () => guardar(id, { impreso: antes }));
  }
  function marcarPagado(id: string, pagado: boolean) {
    const e = encargos.find((x) => x.id === id);
    if (!e) return;
    const antes = estaPagado(e);
    guardar(id, { pagado, pagadoEl: pagado ? hoy() : null });
    avisar(`${pagado ? 'Pagado' : 'Sin pagar'}: ${e.nombre}`, () => guardar(id, { pagado: antes, pagadoEl: e.pagadoEl ?? null }));
  }

  root.querySelectorAll('[data-ctl-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog')!.close()));
  $('[data-ctl-nuevo]').addEventListener('click', () => abrir(formNuevo()));
  const rapido = $<HTMLInputElement>('[data-ctl-buscar]');
  conectarBuscador(rapido, $('[data-ctl-ops]'), true, (o, texto) => {
    rapido.value = ''; rapido.blur();
    abrir(formNuevo({ lineas: [o ? lineaDe(o) : lineaAMano(texto ? texto[0].toUpperCase() + texto.slice(1) : '')] }));
  });

  // ---- Lista ----
  const tabla = $('[data-ctl-tabla]');
  let sucio = false, pendiente = false;

  function pintar() {
    pintarResumen();
    $('[data-ctl-importar]').hidden = !cargado || encargos.length > 0;
    if (vista === 'numeros') pintarNumeros();
    const activo = document.activeElement as HTMLInputElement | null;
    const dentro = activo && tabla.contains(activo) ? activo : null;
    // Si estás a medio escribir una casilla, la lista se repinta al salir de ella
    if (dentro && sucio) { pendiente = true; return; }
    pendiente = false;
    const id = dentro?.closest<HTMLElement>('[data-id]')?.dataset.id, campo = dentro?.dataset.c ?? dentro?.dataset.a;
    tabla.innerHTML = !cargado ? '<p class="ctl-nota">Cargando…</p>' : !encargos.length ? '<p class="ctl-nota">Todavía no hay encargos apuntados.</p>' : ancha.matches ? htmlTabla() : htmlTarjetas();
    if (id && campo) {
      const el = tabla.querySelector<HTMLInputElement>(`[data-id="${id}"] :is([data-c="${campo}"], [data-a="${campo}"])`);
      el?.focus({ preventScroll: true });
    }
  }

  function pintarResumen() {
    const v = resumir(vendidos(encargos)), p = sinPagar(encargos), sin = p.filter((e) => e.precio == null).length;
    const np = sinCobrar(encargos).length;
    $('[data-ctl-npend]').textContent = np ? String(np) : '';
    $('[data-ctl-kpis]').hidden = !encargos.length;
    $('[data-ctl-kpis]').innerHTML = htmlKpis([
      ['Beneficio real', eur(v.beneficio)], ['Ingresos', eur(v.ingresos)], ['Por cobrar', eur(resumir(p).ingresos), sin ? `${cuantos(sin, 'encargo', 'encargos')} sin precio` : ''],
      ['Ventas', n0.format(v.n)], ['Margen', pct(v.margen)],
    ]);
  }

  /** Pendientes, y después un grupo por mes con sus totales. */
  function grupos() {
    const todos = ordenar(filtro === 'pendientes' ? sinCobrar(encargos) : encargos), es = todos.slice(0, limite);
    const pend = es.filter((e) => e.estado === 'pendiente');
    const gs: { titulo: string; nota: string; es: Encargo[] }[] = [];
    if (pend.length) { const r = resumir(sinCobrar(encargos)); gs.push({ titulo: 'Pendientes', nota: `${r.ingresos ? `${eur(r.ingresos)} en total. ` : ''}Primero lo que antes hay que entregar.`, es: pend }); }
    const cuentan = vendidos(encargos), porMes = new Map(agrupar(cuentan, (e) => e.fecha.slice(0, 7)));
    const adelantados = (m: string) => cuentan.filter((e) => e.estado === 'pendiente' && e.fecha.startsWith(m)).length;
    for (const e of es) {
      if (e.estado === 'pendiente') continue;
      const m = e.fecha.slice(0, 7), t = mesLargo(m);
      if (gs.at(-1)?.titulo !== t) { const r = porMes.get(m)!; const k = adelantados(m); gs.push({ titulo: t, nota: `${cuantos(r.n, 'venta', 'ventas')} · ${eur(r.ingresos)} · beneficio ${eur(r.beneficio)}${k ? ` · incluye ${cuantos(k, 'pagado que sigue pendiente', 'pagados que siguen pendientes')}` : ''}`, es: [] }); }
      gs.at(-1)!.es.push(e);
    }
    const quedan = todos.length - es.length;
    return { gs, mas: quedan > 0 ? `<button type="button" class="btn btn--secondary ctl-ver" data-a="vermas">Ver ${n0.format(Math.min(quedan, POR_PAGINA))} más</button>` : '' };
  }

  function htmlTabla() {
    const { gs, mas } = grupos();
    const anchos = [146, 0, 128, 78, 78, 76, 70, 76, 80, 90, 116, 44];
    const celda = (c: string, v: string, falta: string, q: string, nombre: string) => `<td class="d"><input data-c="${c}" inputmode="decimal" autocomplete="off" value="${esc(v)}" placeholder="${falta}" aria-label="${nombre} de ${q}"></td>`;
    const canales = (c: string) => [...new Set([...CANALES, c])].map((x) => `<option ${x === c ? 'selected' : ''}>${esc(x)}</option>`).join('');
    const fila = (e: Encargo) => {
      const q = esc(e.nombre), p = e.estado === 'pendiente', b = beneficio(e), pag = estaPagado(e), imp = estaImpreso(e);
      return `<tr data-id="${esc(e.id)}" class="${p ? 'pend' : ''}${pag ? '' : ' nopag'}${imp ? '' : ' noimp'}">
        <td><input type="date" data-c="${p ? 'entrega' : 'fecha'}" value="${esc(p ? e.entrega ?? '' : e.fecha)}" aria-label="${p ? 'Entrega' : 'Fecha'} de ${q}"></td>
        <td><input data-c="nombre" autocomplete="off" value="${q}" title="${q}${e.nota ? ` · ${esc(e.nota)}` : ''}" aria-label="Encargo"></td>
        <td><select data-c="estado" aria-label="Estado de ${q}"><option value="pendiente" ${p ? 'selected' : ''}>Pendiente</option><option value="vendido" ${p ? '' : 'selected'}>Completado</option></select></td>
        <td><select data-c="impreso" aria-label="Impreso, ${q}"><option value="no" ${imp ? '' : 'selected'}>No</option><option value="si" ${imp ? 'selected' : ''}>Sí</option></select></td>
        <td><select data-c="pagado" aria-label="Pagado, ${q}"><option value="no" ${pag ? '' : 'selected'}>No</option><option value="si" ${pag ? 'selected' : ''}>Sí</option></select></td>
        ${celda('peso', escribirNumero(e.peso), '–', q, 'Peso')}${celda('horas', escribirNumero(e.horas), '–', q, 'Horas')}
        <td class="calc d">${eur2(coste(e))}</td>${celda('precio', escribirNumero(e.precio), 'Falta', q, 'Precio')}
        <td class="calc ben d${b != null && b < 0 ? ' mal' : ''}">${eur2(b)}</td>
        <td><select data-c="canal" aria-label="Vendido en, ${q}">${canales(e.canal)}</select></td>
        <td><button type="button" class="ctl-mas-btn" data-a="editar" aria-label="Más datos de ${q}" title="Cliente, notas, otros gastos, borrar">···</button></td></tr>`;
    };
    return `<table class="ctl-tabla"><colgroup>${anchos.map((w) => `<col${w ? ` style="width:${w}px"` : ''}>`).join('')}</colgroup>
      <thead><tr><th scope="col">Fecha</th><th scope="col">Encargo</th><th scope="col">Estado</th><th scope="col">Impreso</th><th scope="col">Pagado</th><th scope="col" class="d">Peso g</th><th scope="col" class="d">Horas</th><th scope="col" class="d">Coste €</th><th scope="col" class="d">Precio €</th><th scope="col" class="d">Beneficio €</th><th scope="col">Vendido en</th><th scope="col"><span class="sr-only">Más</span></th></tr></thead>
      <tbody>${gs.map((g) => `<tr class="mes"><th colspan="12" scope="colgroup">${esc(g.titulo)}<span>${esc(g.nota)}</span></th></tr>${g.es.map(fila).join('')}`).join('')}</tbody></table>${mas}`;
  }

  function acciones(e: Encargo, p: boolean, pag: boolean) {
    const bs = [
      p && e.precio == null ? '<button type="button" class="btn btn--secondary" data-a="precio">Poner precio</button>' : '',
      p && !estaImpreso(e) ? '<button type="button" class="btn btn--secondary" data-a="impreso">Ya impreso</button>' : '',
      p && e.precio != null ? '<button type="button" class="btn" data-a="vendido">Completar</button>' : '',
      p || pag ? '' : '<button type="button" class="btn" data-a="pagado">Marcar pagado</button>',
    ].join('');
    return bs ? `<div class="ctl-card__acc">${bs}</div>` : '';
  }

  function htmlTarjetas() {
    const { gs, mas } = grupos();
    const tarjeta = (e: Encargo) => {
      const p = e.estado === 'pendiente', b = beneficio(e), pag = estaPagado(e);
      const meta = [p ? (e.entrega ? `Para el ${dia(e.entrega)}` : '') : dia(e.fecha), e.canal, e.peso != null ? `${n0.format(e.peso)} g` : '', e.horas != null ? `${n0.format(e.horas)} h` : '', p && estaImpreso(e) ? 'Impreso' : '', p && pag ? 'Pagado' : ''].filter(Boolean).join(' · ');
      return `<li class="ctl-card" data-id="${esc(e.id)}"><h4><button type="button" data-a="editar">${esc(e.nombre)}</button></h4><span class="ctl-card__precio">${e.precio == null ? '<span class="ctl-falta">Sin precio</span>' : eur(e.precio)}</span>
        <span class="ctl-card__meta">${esc(meta)}</span><span class="ctl-card__ben">${b == null ? '' : `${b < 0 ? 'pierdes' : 'ganas'} ${eur2(Math.abs(b))}`}</span>
        ${acciones(e, p, pag)}</li>`;
    };
    return gs.map((g) => `<h3 class="ctl-mes">${esc(g.titulo)}<span>${esc(g.nota)}</span></h3><ul class="ctl-cards">${g.es.map(tarjeta).join('')}</ul>`).join('') + mas;
  }

  function guardarCasilla(el: HTMLInputElement | HTMLSelectElement) {
    const id = el.closest<HTMLElement>('[data-id]')?.dataset.id, c = el.dataset.c as keyof Encargo | undefined, e = encargos.find((x) => x.id === id);
    sucio = false;
    if (!e || !c) return;
    const txt = el.value.trim();
    if (c === 'estado') { if (txt === 'vendido') marcarVendido(e.id); else guardar(e.id, { estado: 'pendiente', pagado: estaPagado(e), impreso: estaImpreso(e) }); return; }
    if (c === 'pagado') { marcarPagado(e.id, txt === 'si'); return; }
    if (c === 'impreso') { marcarImpreso(e.id, txt === 'si'); return; }
    let v: string | number | null = txt;
    if (c === 'peso' || c === 'horas' || c === 'precio') {
      if (!validar(el as HTMLInputElement)) return;
      v = leerNumero(txt);
    } else if (c === 'entrega') v = txt || null;
    else if (!txt) { el.value = String(e[c] ?? ''); return; } // ni el nombre ni la fecha se quedan vacíos
    if (v === (e[c] ?? null)) return;
    if (c === 'peso' || c === 'horas') aprender(e, { [c]: v as number | null });
    guardar(e.id, { [c]: v });
  }
  tabla.addEventListener('input', (e) => { const el = e.target as HTMLElement; if (el.matches('input')) { sucio = true; el.removeAttribute('aria-invalid'); } });
  tabla.addEventListener('change', (e) => { const el = e.target as HTMLInputElement; if (el.matches('select')) guardarCasilla(el); });
  tabla.addEventListener('focusout', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.matches('input') && sucio) guardarCasilla(el);
    if (pendiente) setTimeout(() => pendiente && pintar());
  });
  tabla.addEventListener('focusin', (e) => { const el = e.target as HTMLInputElement; if (el.matches('input:not([type="date"])')) el.select(); });
  // Enter guarda y baja a la misma casilla del siguiente encargo, como en el Excel. Escape deja lo que había.
  tabla.addEventListener('keydown', (e) => {
    const el = e.target as HTMLInputElement;
    if (!el.matches('input')) return;
    if (e.key === 'Escape') { sucio = false; el.value = el.defaultValue; el.removeAttribute('aria-invalid'); el.blur(); return; }
    const flechas = el.type !== 'date';
    const paso = e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : flechas && e.key === 'ArrowDown' ? 1 : flechas && e.key === 'ArrowUp' ? -1 : 0;
    if (!paso) return;
    e.preventDefault();
    const col = [...tabla.querySelectorAll<HTMLInputElement>(flechas ? `[data-c="${el.dataset.c}"]` : 'input[type="date"]')], sig = col[col.indexOf(el) + paso];
    if (sig) sig.focus(); else el.blur();
  });
  tabla.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!b) return;
    const id = b.closest<HTMLElement>('[data-id]')?.dataset.id ?? '';
    if (b.dataset.a === 'vermas') { limite += POR_PAGINA; pintar(); }
    if (b.dataset.a === 'vendido') marcarVendido(id);
    if (b.dataset.a === 'pagado') marcarPagado(id, true);
    if (b.dataset.a === 'impreso') marcarImpreso(id, true);
    if (b.dataset.a === 'precio') editar(id, '[data-f="precio"]');
    if (b.dataset.a === 'editar') editar(id);
  });
  ancha.addEventListener('change', () => pintar());
  const pulsar = (attr: string, alPulsar: (v: string) => void) => {
    const bs = [...root.querySelectorAll<HTMLElement>(`[${attr}]`)];
    bs.forEach((b) => b.addEventListener('click', () => { bs.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); alPulsar(b.getAttribute(attr)!); }));
  };
  pulsar('data-ctl-filtro', (v) => { filtro = v; limite = POR_PAGINA; pintar(); });
  pulsar('data-ctl-vista', (v) => {
    vista = v;
    root.querySelectorAll<HTMLElement>('[data-ctl]').forEach((x) => (x.hidden = x.dataset.ctl !== vista));
    if (vista === 'numeros') pintarNumeros();
  });

  // ---- Peso y horas de las piezas ----
  const dlgPz = $<HTMLDialogElement>('[data-ctl-dlg-piezas]');
  const falta = (o: Opcion) => o.peso == null || o.horas == null;
  function pintarCuantasPiezas() {
    const n = ops.filter(falta).length;
    $('[data-ctl-pz-n]').textContent = n ? `Faltan ${n} de ${ops.length}. Cada casilla se guarda sola al salir de ella.` : `Las ${ops.length} piezas tienen su peso y sus horas.`;
  }
  function pintarPiezas() {
    const q = $<HTMLInputElement>('[data-ctl-pz-buscar]').value, solo = $<HTMLInputElement>('[data-ctl-pz-faltan]').checked;
    const ls = buscar(ops, q, q ? usos : new Map()).filter((o) => !solo || falta(o));
    const caja = (o: Opcion, k: 'peso' | 'horas', u: string, t: string) => `<label><input class="input" inputmode="decimal" autocomplete="off" data-k="${k}" value="${escribirNumero(o[k])}" aria-label="${t} de ${esc(o.nombre)}"><span aria-hidden="true">${u}</span></label>`;
    $('[data-ctl-pz]').innerHTML = ls.map((o) => `<li data-clave="${esc(o.clave)}">${foto(o.img)}<div class="ctl-pz__n">${esc(o.nombre)}${o.propia ? '<small>Apuntada a mano · <button type="button" data-a="olvidar">Olvidar</button></small>' : ''}</div><div class="ctl-pz__in">${caja(o, 'peso', 'g', 'Peso')}${caja(o, 'horas', 'h', 'Horas')}</div></li>`).join('') || '<li class="ctl-pz__nada">No hay ninguna.</li>';
    pintarCuantasPiezas();
  }
  $('[data-ctl-piezas]').addEventListener('click', () => {
    root.querySelectorAll<HTMLInputElement>('[data-ctl-tarifa] [data-t]').forEach((i) => (i.value = escribirNumero(ajustes.tarifa[i.dataset.t as keyof Tarifa])));
    pintarPiezas();
    dlgPz.showModal();
  });
  $('[data-ctl-pz-buscar]').addEventListener('input', pintarPiezas);
  $('[data-ctl-pz-faltan]').addEventListener('change', pintarPiezas);
  const listaPz = $('[data-ctl-pz]');
  listaPz.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement, clave = el.closest<HTMLElement>('[data-clave]')!.dataset.clave!;
    if (validar(el)) almacen.guardarPiezas({ [clave]: { ...ajustes.piezas[clave], [el.dataset.k!]: leerNumero(el.value) } }).catch(fallo);
  });
  // Enter pasa a la casilla siguiente, para rellenarlas seguidas
  listaPz.addEventListener('keydown', (e) => {
    const el = e.target as HTMLInputElement;
    if (e.key !== 'Enter' || !el.matches('input')) return;
    e.preventDefault();
    const cajas = [...listaPz.querySelectorAll<HTMLInputElement>('input')], sig = cajas[cajas.indexOf(el) + 1];
    if (sig) { sig.focus(); sig.select(); } else el.blur();
  });
  listaPz.addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest('[data-a="olvidar"]')?.closest<HTMLElement>('[data-clave]');
    if (!li) return;
    almacen.guardarPiezas({ [li.dataset.clave!]: null }).catch(fallo);
    li.remove();
  });
  $('[data-ctl-tarifa]').addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement, v = leerNumero(el.value);
    if (!validar(el) || v == null) return;
    almacen.guardarTarifa({ ...ajustes.tarifa, [el.dataset.t!]: v }).catch(fallo);
  });

  // ---- Excel ----
  let leidos: Omit<Encargo, 'id'>[] = [];
  $<HTMLInputElement>('[data-ctl-excel]').addEventListener('change', async (e) => {
    const input = e.currentTarget as HTMLInputElement, txt = $('[data-ctl-excel-txt]'), ok = $<HTMLButtonElement>('[data-ctl-excel-ok]');
    const archivo = input.files?.[0];
    if (!archivo) return;
    ok.hidden = true; txt.textContent = 'Leyendo…';
    try {
      const { leerXlsx } = await import('../lib/xlsx');
      leidos = desdeExcel(leerXlsx(await archivo.arrayBuffer(), 'Encargos'), ajustes.tarifa, cats);
      if (!leidos.length) throw new Error('No hay ningún encargo en ese archivo.');
      const v = resumir(vendidos(leidos as Encargo[])), p = resumir(sinCobrar(leidos as Encargo[]));
      txt.textContent = `He leído ${cuantos(leidos.length, 'encargo', 'encargos')}: ${cuantos(v.n, 'venta', 'ventas')}, ${eur(v.ingresos)} cobrados y ${eur(v.beneficio)} de beneficio. Quedan ${cuantos(p.n, 'pendiente', 'pendientes')} por ${eur(p.ingresos)}.`;
      ok.hidden = false;
    } catch (err) { txt.textContent = (err as Error).message; }
    input.value = '';
  });
  $<HTMLButtonElement>('[data-ctl-excel-ok]').addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    if (b.disabled || encargos.length) return; // una sola vez
    b.disabled = true;
    try { await almacen.importar(leidos); b.hidden = true; $('[data-ctl-excel-txt]').textContent = ''; avisar(cuantos(leidos.length, 'encargo guardado', 'encargos guardados')); }
    catch (err) { fallo(err); }
    b.disabled = false;
  });
  $('[data-ctl-bajar]').addEventListener('click', async () => {
    try {
      const { crearXlsx } = await import('../lib/xlsx');
      const cab = (v: string): Celda => ({ v, s: 'cab' });
      const blob = crearXlsx([
        { nombre: 'Encargos', filas: aExcel(encargos, nombreCat), anchos: [12, 44, 12, 9, 9, 12, 12, 14, 12, 14, 12, 12, 14, 11, 13, 13, 18, 30] },
        { nombre: 'Piezas', filas: [['Pieza', 'Peso (g)', 'Horas', 'Precio (€)'].map(cab), ...ops.map((o): Celda[] => [{ v: o.nombre }, { v: o.peso }, { v: o.horas }, { v: o.precio, s: 'eur' }])], anchos: [52, 12, 12, 12] },
      ]);
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `control-daniro3d-${hoy()}.xlsx` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (err) { fallo(err); }
  });

  // ---- Desde Pedidos y Encargos ----
  const junto = (x: unknown) => normal(String(x)).replace(/\s/g, '');
  /** Pasa un pedido de la web a Control con las piezas, el precio y el cliente puestos. */
  function desdePedido(p: any) {
    const lineas = (p.lineas ?? []).map((l: any): LineaF => {
      const elegidas = [...Object.values(l.opciones ?? {}), l.nombre].map(junto);
      const suyas = ops.filter((o) => o.clave === l.slug || o.clave.startsWith(`${l.slug}|`));
      const o = suyas.find((x) => x.clave.includes('|') && elegidas.some((e) => e.includes(junto(x.clave.split('|')[1])))) ?? (suyas.length === 1 ? suyas[0] : undefined);
      const base = o ? lineaDe(o) : lineaAMano(String(l.nombre ?? ''));
      return { ...base, tipo: base.tipo || productos.find((x) => x.slug === l.slug)?.categoria || '', n: Number(l.cantidad) || 1, precio: l.precio ?? null };
    });
    const personal = (p.lineas ?? []).filter(lineaPersonalizada).map((l: any) => l.personalizacion).filter(Boolean).join(' · ');
    abrir(formNuevo({ lineas: lineas.length ? lineas : [lineaAMano('Pedido de la web')], canal: 'Web', pedido: p.id, nota: [p.cliente?.nombre, personal].filter(Boolean).join(': ').slice(0, 500) }));
  }
  /** Lo mismo con un encargo a medida del formulario: no trae precio ni pieza, solo lo que escribió el cliente. */
  function desdeEncargo(x: any) {
    const frase = String(x.descripcion ?? '').split('\n')[0].trim();
    abrir(formNuevo({ lineas: [lineaAMano(frase.length > 60 ? `${frase.slice(0, 57).trimEnd()}…` : frase)], canal: 'Web', pedido: x.id, nota: String(x.nombre ?? '') }));
  }

  return {
    empezar, desdePedido, desdeEncargo,
    enControl: (id: string) => encargos.some((e) => e.pedido === id),
    productos: (ps: any[], mini: (p: any) => string) => { productos = ps; miniatura = mini; recalcularOpciones(); },
  };
}
