// Panel de administración: pedidos, encargos, productos y publicación.
// Todo lo protege firestore.rules: solo los UID que estén en la colección "admins" pueden leer y escribir aquí.
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, getDocs, getDoc, doc, setDoc, updateDoc, deleteDoc, query, orderBy, limit, writeBatch, serverTimestamp, onSnapshot, type Unsubscribe } from 'firebase/firestore';
import { ref, getDownloadURL } from 'firebase/storage';
import { firebaseActivo, auth, db, storage, mensajeError, prepararGoogle, entrarConGoogle } from '../lib/firebase';
import { textoFecha, esc, enlazar, lineaPersonalizada } from '../lib/estados';
import { referencia } from '../lib/pedido/guardar';
import { conectarControl } from './control';
import { almacenFirestore } from '../lib/control-datos';
import { estadoAvisos, activarAvisos, desactivarAvisos, probarAvisos, esIOS, instalada, type EstadoAvisos } from '../lib/avisos';

// Una foto de la galería. Las que se suben desde el panel se guardan en Firestore (colección "fotos", campo foto = id)
// con una miniatura pequeña (mini) para el panel; las del repositorio usan "preview"; las antiguas de Storage, "url".
type Foto = { archivo: string; alt: string; foto?: string; mini?: string; url?: string; preview?: string };
type Prod = Record<string, any> & { slug: string; nombre: string; galeria: Foto[] };

const root = document.querySelector<HTMLElement>('[data-admin]')!;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
const cfg = JSON.parse($('[data-config]').textContent!) as { cats: { slug: string; nombre: string }[]; estados: { id: string; txt: string }[] };
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const nombreCat = (s: string) => cfg.cats.find((c) => c.slug === s)?.nombre ?? s;
const selEstado = (actual: string, attr: string) =>
  `<select class="select" ${attr} aria-label="Estado">${cfg.estados.map((e) => `<option value="${e.id}" ${e.id === actual ? 'selected' : ''}>${e.txt}</option>`).join('')}</select>`;

// Los encargos de todas las plataformas, con sus costes y sus números (pestaña Control)
let control: ReturnType<typeof conectarControl>;
/** Botón para apuntar en Control un pedido o un encargo de la web, o el aviso de que ya está. */
const botonControl = (id: string) => (control.enControl(id) ? '<span class="meta">Ya está en Control</span>' : '<button type="button" class="btn btn--secondary btn--sm" data-a-control>Pasar a Control</button>');

const mostrar = (sel: string, on: boolean) => ($(sel).hidden = !on);

if (!firebaseActivo) {
  mostrar('[data-estado-carga]', false);
  mostrar('[data-sin-firebase]', true);
} else {
  iniciar();
}

function iniciar() {
  // ---- Acceso ----
  $<HTMLFormElement>('[data-login]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    try { await signInWithEmailAndPassword(auth(), String(fd.get('email')), String(fd.get('pass'))); }
    catch (err) { $('[data-login-error]').textContent = mensajeError(err); }
  });
  prepararGoogle().then((m) => { if (m) $('[data-login-error]').textContent = m; });
  $('[data-google]').addEventListener('click', async () => {
    $('[data-login-error]').textContent = '';
    try { await entrarConGoogle(); } catch (err) { $('[data-login-error]').textContent = mensajeError(err); }
  });
  $('[data-salir]').addEventListener('click', () => signOut(auth()));
  $('[data-copiar-uid]').addEventListener('click', () => navigator.clipboard?.writeText($('[data-uid]').textContent ?? ''));

  onAuthStateChanged(auth(), async (u) => {
    mostrar('[data-estado-carga]', false);
    mostrar('[data-user]', Boolean(u));
    mostrar('[data-login]', !u);
    mostrar('[data-no-admin]', false);
    mostrar('[data-app]', false);
    escuchas.forEach((parar) => parar()); escuchas = [];
    if (!u) return;
    $('[data-user-email]').textContent = u.email ?? '';
    let admin = false;
    try { admin = (await getDoc(doc(db(), 'admins', u.uid))).exists(); } catch { admin = false; }
    if (!admin) { $('[data-uid]').textContent = u.uid; mostrar('[data-no-admin]', true); return; }
    mostrar('[data-app]', true);
    // Las visitas del administrador a la web no cuentan en las estadísticas (en este dispositivo)
    try { localStorage.setItem('daniro-no-contar', '1'); } catch {}
    pintarAvisos();
    escucharPedidos();
    escuchas.push(...control.empezar());
    cargarTodo();
  });

  control = conectarControl({ root, almacen: almacenFirestore, cats: cfg.cats, mensajeError, alCambiar: () => { pintarSiLibre('[data-lista-pedidos]', pintarPedidos); pintarSiLibre('[data-lista-encargos]', pintarEncargos); } });

  // ---- Pestañas ----
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  tabs.forEach((t) => t.addEventListener('click', () => {
    tabs.forEach((x) => { x.setAttribute('aria-selected', String(x === t)); x.tabIndex = x === t ? 0 : -1; });
    root.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
    if (t.dataset.tab === 'estadisticas') cargarEstadisticas();
  }));
  // Los avisos del móvil abren /admin#pedidos o /admin#encargos
  const irAlHash = () => tabs.find((t) => `#${t.dataset.tab}` === location.hash)?.click();
  addEventListener('hashchange', irAlHash);
  setTimeout(irAlHash);
  conectarEstadisticas();
  root.querySelectorAll('[data-recargar]').forEach((b) => b.addEventListener('click', cargarTodo));
  $('[data-filtro-pedidos]').addEventListener('change', pintarPedidos);
  $('[data-tipo-pedidos]').addEventListener('change', pintarPedidos);
  // Si llega un cambio mientras escribes una nota, se pinta al salir del cuadro (para no borrarte lo escrito)
  root.addEventListener('focusout', () => setTimeout(() => {
    if (document.activeElement?.matches('textarea') && root.contains(document.activeElement)) return;
    pendientes.forEach((pintar) => pintar()); pendientes.clear();
  }));
  $('[data-filtro-encargos]').addEventListener('change', pintarEncargos);
  $('[data-buscar-producto]').addEventListener('input', pintarProductos);
  conectarEditor();
  conectarPublicar();
  conectarAvisos();
}

// ---- Avisos de pedidos (notificaciones en el móvil) e instalación de la app ----
const TEXTO_AVISOS: Record<EstadoAvisos, string> = {
  activos: 'Activados: cuando entre un pedido o un encargo te llegará un aviso a este dispositivo, aunque tengas la app cerrada.',
  apagados: 'Actívalos para recibir un aviso en este móvil cada vez que alguien haga un pedido o un encargo.',
  bloqueados: 'Las notificaciones están bloqueadas para esta web. Permítelas en los ajustes del navegador (el candado junto a la dirección → Notificaciones) y recarga.',
  'instalar-ios': 'En iPhone, primero añade esta página a la pantalla de inicio (Compartir → Añadir a pantalla de inicio), ábrela desde ese icono y activa aquí los avisos.',
  'no-compatible': 'Este navegador no admite avisos. En Android usa Chrome; en iPhone, añade la página a la pantalla de inicio.',
};
async function pintarAvisos(ok = false) {
  const e = await estadoAvisos();
  const txt = $('[data-avisos-estado]');
  txt.textContent = TEXTO_AVISOS[e];
  txt.toggleAttribute('data-ok', ok || e === 'activos');
  mostrar('[data-avisos-activar]', e === 'apagados');
  mostrar('[data-avisos-probar]', e === 'activos');
  mostrar('[data-avisos-desactivar]', e === 'activos');
}
let instalar: (Event & { prompt: () => Promise<void> }) | null = null;
function conectarAvisos() {
  const boton = (sel: string, fn: () => Promise<void>) => {
    const b = $<HTMLButtonElement>(sel);
    b.addEventListener('click', async () => {
      const txt = b.textContent; b.disabled = true; b.textContent = 'Un momento…';
      try { await fn(); }
      catch (err) {
        const m = (err as Error)?.message;
        $('[data-avisos-estado]').textContent = m === 'bloqueados' ? TEXTO_AVISOS.bloqueados
          : m === 'sin-permiso' ? 'No has dado permiso. Vuelve a pulsar «Activar avisos» y elige «Permitir».'
          : `No se pudo: ${mensajeError(err).replace(/^Ha habido un error \((.*)\)\.$/, '$1')}`;
      } finally { b.disabled = false; b.textContent = txt; }
    });
  };
  boton('[data-avisos-activar]', async () => { await activarAvisos(); await pintarAvisos(true); });
  boton('[data-avisos-desactivar]', async () => { await desactivarAvisos(); await pintarAvisos(); });
  boton('[data-avisos-probar]', async () => {
    const n = await probarAvisos();
    $('[data-avisos-estado]').textContent = n ? `Aviso de prueba enviado a ${n} ${n === 1 ? 'dispositivo' : 'dispositivos'}. Debería llegarte en unos segundos.` : 'No hay ningún dispositivo con los avisos activados.';
  });

  // Android/Chrome ofrece instalar la web como app: lo enseñamos como botón en el panel
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); instalar = e as typeof instalar; mostrar('[data-instalar]', !instalada()); });
  $('[data-instalar]').addEventListener('click', async () => { await instalar?.prompt(); instalar = null; mostrar('[data-instalar]', false); });
  addEventListener('appinstalled', () => mostrar('[data-instalar]', false));
  if (esIOS() && !instalada()) mostrar('[data-instalar]', false);
}

let pedidos: any[] = [], encargos: any[] = [], productos: Prod[] = [];
let previews = new Map<string, string>(); // "slug/archivo" -> miniatura de las fotos del repositorio
let catalogoInicial: Prod[] = [];

// Pedidos y encargos en directo: los nuevos aparecen solos y los cambios de estado se guardan al momento
// (el cliente los ve igual de rápido en "Mi cuenta").
let escuchas: Unsubscribe[] = [];
const pendientes = new Set<() => void>();
function pintarSiLibre(lista: string, pintar: () => void) {
  const activo = document.activeElement;
  if (activo?.matches('textarea') && $(lista).contains(activo)) { pendientes.add(pintar); return; }
  pintar();
}
function escucharPedidos() {
  const fallo = (lista: string) => (err: unknown) => { $(lista).innerHTML = `<li class="error">${esc(mensajeError(err))}</li>`; };
  escuchas = [
    onSnapshot(query(collection(db(), 'pedidos'), orderBy('creado', 'desc'), limit(300)), (s) => {
      pedidos = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      pintarSiLibre('[data-lista-pedidos]', pintarPedidos);
    }, fallo('[data-lista-pedidos]')),
    onSnapshot(query(collection(db(), 'encargos'), orderBy('creado', 'desc'), limit(300)), (s) => {
      encargos = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      pintarSiLibre('[data-lista-encargos]', pintarEncargos);
    }, fallo('[data-lista-encargos]')),
  ];
}

async function cargarTodo() {
  try {
    const [pr, ini] = await Promise.all([
      getDocs(collection(db(), 'productos')),
      fetch('/admin/catalogo-inicial.json').then((r) => r.json()).catch(() => ({ productos: [] })),
    ]);
    productos = pr.docs.map((d) => ({ ...(d.data() as Prod), slug: d.id })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    catalogoInicial = ini.productos ?? [];
    previews = new Map(catalogoInicial.flatMap((p) => p.galeria.map((g) => [`${p.slug}/${g.archivo}`, g.preview ?? ''] as [string, string])));
    pintarProductos();
    control.productos(productos, miniatura);
  } catch (err) {
    $('[data-lista-productos]').innerHTML = `<li class="error">${esc(mensajeError(err))}</li>`;
  }
}

// ---- Pedidos ----
function pintarPedidos() {
  const f = $<HTMLSelectElement>('[data-filtro-pedidos]').value;
  const tipo = $<HTMLSelectElement>('[data-tipo-pedidos]').value;
  const personal = (p: any) => (p.lineas ?? []).some(lineaPersonalizada);
  const ls = pedidos.filter((p) => (!f || p.estado === f) && (!tipo || (tipo === 'personalizado') === personal(p)));
  $('[data-n-pedidos]').textContent = String(pedidos.filter((p) => p.estado === 'nuevo').length || '');
  $('[data-lista-pedidos]').innerHTML = ls.map((p) => `
    <li data-id="${esc(p.id)}">
      <div class="fila"><span class="ref">Pedido ${esc(referencia(p.id))}${personal(p) ? ' <span class="chip-tipo">Personalizado</span>' : ''}</span>${selEstado(p.estado, 'data-estado-pedido')}</div>
      <div class="meta">${esc(textoFecha(p.creado))} · ${esc(p.metodo)}${p.uid ? ' · con cuenta' : ''}</div>
      <div><strong>${esc(p.cliente?.nombre)}</strong>${p.cliente?.telefono ? ` · <a href="https://wa.me/34${esc(String(p.cliente.telefono).replace(/\D/g, '').slice(-9))}" target="_blank" rel="noopener">${esc(p.cliente.telefono)}</a>` : ''}${p.cliente?.email ? ` · <a href="mailto:${esc(p.cliente.email)}">${esc(p.cliente.email)}</a>` : ''}</div>
      ${p.cliente?.notas ? `<div class="meta">Notas: ${esc(p.cliente.notas)}</div>` : ''}
      <ul class="lineas">${(p.lineas ?? []).map((l: any) => `<li>${esc(l.nombre)} × ${esc(l.cantidad)} — ${l.precio == null ? 'a consultar' : eur.format(l.precio * l.cantidad)}${l.opciones && Object.keys(l.opciones).length ? ` · ${esc(Object.entries(l.opciones).map(([k, v]) => `${k}: ${v}`).join(' · '))}` : ''}${l.personalizacion ? ` · <em>${esc(l.personalizacion)}</em>` : ''}</li>`).join('')}</ul>
      <div class="fila"><strong>Total: ${eur.format(p.total ?? 0)}${p.hayConsultas ? ' + piezas a consultar' : ''}</strong></div>
      <label class="meta" for="nota-${esc(p.id)}">Nota para el cliente (la ve en "Mi cuenta"; p. ej. fecha de entrega o precio final)</label>
      <textarea class="textarea" id="nota-${esc(p.id)}" data-respuesta maxlength="1000">${esc(p.respuesta ?? '')}</textarea>
      <div class="fila"><button type="button" class="btn btn--sm" data-guardar-nota>Guardar nota</button>${botonControl(p.id)}</div>
    </li>`).join('') || '<li class="meta">No hay pedidos.</li>';
  const lista = $('[data-lista-pedidos]');
  lista.querySelectorAll<HTMLSelectElement>('[data-estado-pedido]').forEach((s) => s.addEventListener('change', async () => {
    const id = s.closest<HTMLElement>('li')!.dataset.id!;
    try { await updateDoc(doc(db(), 'pedidos', id), { estado: s.value }); }
    catch (err) { alert(mensajeError(err)); pintarPedidos(); }
  }));
  lista.querySelectorAll<HTMLButtonElement>('[data-a-control]').forEach((b) => b.addEventListener('click', () => control.desdePedido(pedidos.find((p) => p.id === b.closest<HTMLElement>('li')!.dataset.id))));
  lista.querySelectorAll<HTMLButtonElement>('[data-guardar-nota]').forEach((b) => b.addEventListener('click', async () => {
    const li = b.closest<HTMLElement>('li')!;
    const txt = li.querySelector<HTMLTextAreaElement>('[data-respuesta]')!.value.trim();
    try { await updateDoc(doc(db(), 'pedidos', li.dataset.id!), { respuesta: txt }); b.textContent = 'Guardada'; setTimeout(() => (b.textContent = 'Guardar nota'), 1500); }
    catch (err) { alert(mensajeError(err)); }
  }));
}

// ---- Encargos ----
function pintarEncargos() {
  const f = $<HTMLSelectElement>('[data-filtro-encargos]').value;
  const ls = encargos.filter((x) => !f || x.estado === f);
  $('[data-n-encargos]').textContent = String(encargos.filter((x) => x.estado === 'nuevo').length || '');
  $('[data-lista-encargos]').innerHTML = ls.map((x) => `
    <li data-id="${esc(x.id)}">
      <div class="fila"><span class="ref">Encargo ${esc(referencia(x.id))}</span>${selEstado(x.estado, 'data-estado-encargo')}</div>
      <div class="meta">${esc(textoFecha(x.creado))}${x.uid ? ' · con cuenta' : ''}</div>
      <div><strong>${esc(x.nombre)}</strong> · ${esc(x.contacto)}</div>
      <p style="white-space: pre-line; overflow-wrap: anywhere">${enlazar(x.descripcion)}</p>
      ${x.medidas ? `<div class="meta">Medidas: ${esc(x.medidas)}</div>` : ''}
      ${x.archivo ? `<div><button type="button" class="btn btn--secondary btn--sm" data-descargar="${esc(x.archivo.ruta)}">Descargar ${esc(x.archivo.nombre)}</button></div>` : ''}
      <label class="meta" for="resp-${esc(x.id)}">Respuesta para el cliente (la ve en "Mi cuenta")</label>
      <textarea class="textarea" id="resp-${esc(x.id)}" data-respuesta>${esc(x.respuesta ?? '')}</textarea>
      <div class="fila"><button type="button" class="btn btn--sm" data-guardar-respuesta>Guardar respuesta</button>${botonControl(x.id)}</div>
    </li>`).join('') || '<li class="meta">No hay encargos.</li>';
  const lista = $('[data-lista-encargos]');
  lista.querySelectorAll<HTMLSelectElement>('[data-estado-encargo]').forEach((s) => s.addEventListener('change', async () => {
    const id = s.closest<HTMLElement>('li')!.dataset.id!;
    try { await updateDoc(doc(db(), 'encargos', id), { estado: s.value }); }
    catch (err) { alert(mensajeError(err)); pintarEncargos(); }
  }));
  lista.querySelectorAll<HTMLButtonElement>('[data-a-control]').forEach((b) => b.addEventListener('click', () => control.desdeEncargo(encargos.find((x) => x.id === b.closest<HTMLElement>('li')!.dataset.id))));
  lista.querySelectorAll<HTMLButtonElement>('[data-guardar-respuesta]').forEach((b) => b.addEventListener('click', async () => {
    const li = b.closest<HTMLElement>('li')!;
    const txt = li.querySelector<HTMLTextAreaElement>('[data-respuesta]')!.value.trim();
    try { await updateDoc(doc(db(), 'encargos', li.dataset.id!), { respuesta: txt }); b.textContent = 'Guardada'; setTimeout(() => (b.textContent = 'Guardar respuesta'), 1500); }
    catch (err) { alert(mensajeError(err)); }
  }));
  lista.querySelectorAll<HTMLButtonElement>('[data-descargar]').forEach((b) => b.addEventListener('click', async () => {
    try { window.open(await getDownloadURL(ref(storage(), b.dataset.descargar!)), '_blank'); } catch (err) { alert(mensajeError(err)); }
  }));
}

// ---- Productos ----
const miniatura = (p: Prod) => {
  const g = p.galeria?.[0];
  return g ? g.mini || g.url || previews.get(`${p.slug}/${g.archivo}`) || '' : '';
};
const precioTxt = (p: Prod) => p.precio?.tipo === 'consultar' || !p.precio ? 'A consultar' : `${p.precio.tipo === 'desde' ? 'Desde ' : ''}${eur.format(p.precio.importe)}`;

function pintarProductos() {
  const q = $<HTMLInputElement>('[data-buscar-producto]').value.toLowerCase().trim();
  $('[data-n-productos]').textContent = String(productos.length || '');
  mostrar('[data-importar]', productos.length === 0);
  const ls = productos.filter((p) => !q || `${p.nombre} ${p.slug} ${nombreCat(p.categoria)}`.toLowerCase().includes(q));
  $('[data-lista-productos]').innerHTML = ls.map((p) => `
    <li>
      <img src="${esc(miniatura(p))}" alt="" loading="lazy" />
      <div><div class="p-nombre">${esc(p.nombre)}</div><div class="p-meta">${esc(nombreCat(p.categoria))} · ${esc(precioTxt(p))}${p.ejemplo ? ' · encargo hecho' : ''}${p.destacado ? ' · destacado' : ''}</div></div>
      <button type="button" class="btn btn--secondary btn--sm" data-editar="${esc(p.slug)}">Editar</button>
    </li>`).join('');
  root.querySelectorAll<HTMLButtonElement>('[data-editar]').forEach((b) => b.addEventListener('click', () => abrirEditor(productos.find((p) => p.slug === b.dataset.editar)!)));
}

// Importar productos.json a Firestore (una vez)
document.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-importar-btn]');
  if (!b || !catalogoInicial.length) return;
  if (!confirm(`Se van a crear ${catalogoInicial.length} productos en Firestore. ¿Seguir?`)) return;
  b.disabled = true; b.textContent = 'Importando…';
  try {
    const batch = writeBatch(db());
    for (const p of catalogoInicial) {
      const { slug, ...resto } = p;
      batch.set(doc(db(), 'productos', slug), { ...resto, slug, galeria: p.galeria.map(({ preview, ...g }) => g) });
    }
    await batch.commit();
    await cargarTodo();
  } catch (err) { alert(mensajeError(err)); b.disabled = false; b.textContent = 'Importar el catálogo actual'; }
});

let editando: Prod | null = null;
let fotos: Foto[] = [];

function conectarEditor() {
  const dlg = $<HTMLDialogElement>('[data-editor]');
  const form = $<HTMLFormElement>('[data-form-producto]');
  $('[data-nuevo]').addEventListener('click', () => abrirEditor(null));
  $('[data-cerrar-editor]').addEventListener('click', () => dlg.close());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('[data-ed-error]'); err.textContent = '';
    const fd = new FormData(form);
    const s = (k: string) => String(fd.get(k) ?? '').trim();
    const lista = (k: string) => s(k).split(',').map((x) => x.trim()).filter(Boolean);
    const slug = (editando?.slug ?? s('slug')).toLowerCase();
    if (!s('nombre')) { err.textContent = 'Falta el nombre.'; return; }
    if (!/^[a-z0-9-]+$/.test(slug)) { err.textContent = 'El slug solo puede tener minúsculas, números y guiones.'; return; }
    if (!editando && productos.some((p) => p.slug === slug)) { err.textContent = 'Ya hay un producto con ese slug.'; return; }
    if (!fotos.length) { err.textContent = 'Sube al menos una foto.'; return; }
    const tipo = s('precioTipo');
    const importe = Number(s('precioImporte'));
    if (tipo !== 'consultar' && !(importe >= 0 && s('precioImporte'))) { err.textContent = 'Pon el importe del precio o elige "A consultar".'; return; }
    const variantes = s('variantes').split('\n').map((l) => l.split('=').map((x) => x.trim())).filter(([n]) => n)
      .map(([nombre, pr]) => ({ nombre, precio: !pr || /consult/i.test(pr) ? null : Number(pr.replace(',', '.')) }));
    const precio = tipo === 'consultar' ? { tipo } : { tipo, importe, ...(s('precioUnidad') ? { unidad: s('precioUnidad') } : {}) };
    const enlaceDe = (k: string, dominio: string, nombre: string) => {
      const u = s(k);
      if (!u) return { ok: true, v: null };
      try { const h = new URL(u); if (h.protocol === 'https:' && h.hostname.includes(dominio)) return { ok: true, v: u }; } catch {}
      err.textContent = `El enlace de ${nombre} tiene que ser un anuncio de ${nombre} (https://…).`;
      return { ok: false, v: null };
    };
    const vinted = enlaceDe('vinted', 'vinted.', 'Vinted');
    const wallapop = enlaceDe('wallapop', 'wallapop.com', 'Wallapop');
    if (!vinted.ok || !wallapop.ok) return;
    const datos: Prod = {
      ...(editando ?? {}),
      slug, nombre: s('nombre'), categoria: s('categoria'),
      etiquetas: lista('etiquetas'), descripcionCorta: s('descripcionCorta'), descripcionLarga: s('descripcionLarga') || s('descripcionCorta'),
      precio, variantes, materiales: lista('materiales'), colores: lista('colores'),
      dimensiones: s('dimensiones') || null, tiempoFabricacion: s('tiempoFabricacion') || null,
      personalizacion: { disponible: fd.get('persDisponible') === 'on', notas: s('persNotas') || null },
      destacado: fd.get('destacado') === 'on', colorAElegir: fd.get('colorAElegir') === 'on', ejemplo: fd.get('ejemplo') === 'on',
      composicion: s('composicion') || null,
      vinted: vinted.v, wallapop: wallapop.v,
      fechaAlta: s('fechaAlta') || new Date().toISOString().slice(0, 10),
      galeria: fotos.map(({ preview, ...g }) => g),
      actualizado: serverTimestamp(),
    };
    try {
      await setDoc(doc(db(), 'productos', slug), datos);
      // Las fotos que se han quitado del producto se borran de Firestore
      const quitadas = (editando?.galeria ?? []).map((g) => g.foto).filter((id): id is string => Boolean(id) && !fotos.some((f) => f.foto === id));
      await Promise.all(quitadas.map((id) => deleteDoc(doc(db(), 'fotos', id)).catch(() => {})));
      dlg.close();
      await cargarTodo();
      avisarPublicar();
    } catch (e2) { err.textContent = mensajeError(e2); }
  });

  $('[data-borrar-producto]').addEventListener('click', async () => {
    if (!editando || !confirm(`¿Borrar "${editando.nombre}"? Desaparecerá de la web en la próxima publicación.`)) return;
    try {
      const ids = (editando.galeria ?? []).map((g) => g.foto).filter((id): id is string => Boolean(id));
      await deleteDoc(doc(db(), 'productos', editando.slug));
      await Promise.all(ids.map((id) => deleteDoc(doc(db(), 'fotos', id)).catch(() => {})));
      dlg.close(); await cargarTodo(); avisarPublicar();
    }
    catch (err) { $('[data-ed-error]').textContent = mensajeError(err); }
  });

  // Subir fotos: se reducen en el navegador y se guardan en Firestore (colección "fotos"), sin Firebase Storage.
  // Al publicar, Vercel las descarga y Astro genera las versiones optimizadas para la web.
  $<HTMLInputElement>('[data-subir]').addEventListener('change', async (e) => {
    const input = e.currentTarget as HTMLInputElement;
    const estado = $('[data-subir-estado]');
    const slug = (editando?.slug ?? $<HTMLInputElement>('#p-slug').value.trim()).toLowerCase();
    if (!/^[a-z0-9-]+$/.test(slug)) { estado.textContent = 'Escribe primero el nombre del producto.'; input.value = ''; return; }
    const files = [...(input.files ?? [])];
    for (const [i, f] of files.entries()) {
      estado.textContent = `Subiendo ${i + 1} de ${files.length}…`;
      try {
        const grande = await reducir(f, [1600, 1400, 1200], 950_000);
        const mini = await reducir(f, [240], 40_000);
        const r = doc(collection(db(), 'fotos'));
        await setDoc(r, { data: grande, producto: slug, creado: serverTimestamp() });
        fotos.push({ archivo: `${r.id}.jpg`, alt: $<HTMLInputElement>('#p-nombre').value || slug, foto: r.id, mini });
        pintarFotos();
      } catch (err) {
        estado.textContent = (err as Error)?.message === 'formato'
          ? `No se puede leer «${f.name}». Usa fotos JPG o PNG (en iPhone: Ajustes → Cámara → Formatos → Más compatible).`
          : mensajeError(err);
        input.value = ''; return;
      }
    }
    estado.textContent = 'Fotos subidas. Recuerda pulsar Guardar.';
    input.value = '';
  });

  $('[data-fotos]').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-f]');
    if (!b) return;
    const i = Number(b.closest<HTMLElement>('li')!.dataset.i);
    if (b.dataset.f === 'subir' && i > 0) [fotos[i - 1], fotos[i]] = [fotos[i], fotos[i - 1]];
    if (b.dataset.f === 'bajar' && i < fotos.length - 1) [fotos[i + 1], fotos[i]] = [fotos[i], fotos[i + 1]];
    if (b.dataset.f === 'quitar') fotos.splice(i, 1);
    pintarFotos();
  });
  $('[data-fotos]').addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.alt != null) fotos[Number(t.closest<HTMLElement>('li')!.dataset.i)].alt = t.value;
  });
}

/**
 * Reduce una foto a JPEG para guardarla en Firestore (un documento admite ~1 MB).
 * Prueba de mayor a menor tamaño y calidad hasta que el resultado (data URL) quepa en `limite` caracteres.
 */
async function reducir(f: File, lados: number[], limite: number): Promise<string> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { throw new Error('formato'); }
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  let url = '';
  for (const lado of lados) {
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // las PNG transparentes quedan sobre blanco
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.86, 0.78, 0.7, 0.6]) {
      url = c.toDataURL('image/jpeg', q);
      if (url.length <= limite) { bmp.close(); return url; }
    }
  }
  bmp.close();
  return url;
}

/** Aviso tras guardar o borrar: los cambios llegan a la web al publicar. */
function avisarPublicar() {
  $('[data-cambios]').hidden = false;
}

function pintarFotos() {
  const slug = editando?.slug ?? '';
  $('[data-fotos]').innerHTML = fotos.map((g, i) => `
    <li data-i="${i}">
      <img src="${esc(g.mini || g.url || g.preview || previews.get(`${slug}/${g.archivo}`) || '')}" alt="" />
      <input class="input" data-alt value="${esc(g.alt)}" aria-label="Descripción de la foto ${i + 1}" />
      <div class="acciones">
        <button type="button" data-f="subir" aria-label="Subir foto">↑</button>
        <button type="button" data-f="bajar" aria-label="Bajar foto">↓</button>
        <button type="button" data-f="quitar" aria-label="Quitar foto">✕</button>
      </div>
    </li>`).join('') || '<li class="hint">Sin fotos todavía.</li>';
}

function abrirEditor(p: Prod | null) {
  editando = p;
  fotos = p ? p.galeria.map((g) => ({ ...g })) : [];
  const form = $<HTMLFormElement>('[data-form-producto]');
  form.reset();
  $('[data-ed-error]').textContent = '';
  $('[data-ed-titulo]').textContent = p ? `Editar: ${p.nombre}` : 'Nuevo producto';
  $('[data-borrar-producto]').hidden = !p;
  const set = (name: string, v: unknown) => {
    const el = form.elements.namedItem(name) as HTMLInputElement | null;
    if (!el) return;
    if (el.type === 'checkbox') el.checked = Boolean(v); else el.value = v == null ? '' : String(v);
  };
  const slugInput = $<HTMLInputElement>('#p-slug');
  slugInput.readOnly = Boolean(p);
  if (p) {
    set('nombre', p.nombre); set('slug', p.slug); set('categoria', p.categoria); set('fechaAlta', p.fechaAlta);
    set('descripcionCorta', p.descripcionCorta); set('descripcionLarga', p.descripcionLarga);
    set('precioTipo', p.precio?.tipo ?? 'consultar'); set('precioImporte', p.precio?.importe); set('precioUnidad', p.precio?.unidad);
    set('variantes', (p.variantes ?? []).map((v: any) => `${v.nombre} = ${v.precio ?? 'consultar'}`).join('\n'));
    set('materiales', (p.materiales ?? []).join(', ')); set('colores', (p.colores ?? []).join(', '));
    set('dimensiones', p.dimensiones); set('tiempoFabricacion', p.tiempoFabricacion);
    set('etiquetas', (p.etiquetas ?? []).join(', ')); set('composicion', p.composicion);
    set('persNotas', p.personalizacion?.notas); set('persDisponible', p.personalizacion?.disponible);
    set('destacado', p.destacado); set('colorAElegir', p.colorAElegir); set('ejemplo', p.ejemplo);
    set('vinted', p.vinted); set('wallapop', p.wallapop);
  } else {
    set('fechaAlta', new Date().toISOString().slice(0, 10)); set('materiales', 'PLA');
    // El slug se propone a partir del nombre
    $<HTMLInputElement>('#p-nombre').oninput = (e) => {
      slugInput.value = (e.target as HTMLInputElement).value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    };
  }
  if (p) $<HTMLInputElement>('#p-nombre').oninput = null;
  pintarFotos();
  $<HTMLDialogElement>('[data-editor]').showModal();
}

// ---- Publicar (Deploy Hook de Vercel) ----
function conectarPublicar() {
  const hookInput = $<HTMLInputElement>('[data-hook]');
  const estado = $('[data-publicar-estado]');
  const ajustes = () => doc(db(), 'ajustes', 'publicacion');
  getDoc(ajustes()).then((d) => {
    const a = d.data() ?? {};
    hookInput.value = a.deployHook ?? '';
    if (a.ultima) estado.textContent = `Última publicación: ${textoFecha(a.ultima)}`;
  }).catch(() => {});
  $('[data-guardar-hook]').addEventListener('click', async () => {
    const url = hookInput.value.trim();
    if (url && !/^https:\/\/api\.vercel\.com\//.test(url)) { estado.textContent = 'Esa URL no parece un Deploy Hook de Vercel.'; return; }
    try { await setDoc(ajustes(), { deployHook: url }, { merge: true }); estado.textContent = 'Guardado.'; }
    catch (err) { estado.textContent = mensajeError(err); }
  });
  // Hay dos botones de publicar: el de esta pestaña y el aviso de cambios sin publicar de Productos
  root.querySelectorAll('[data-publicar]').forEach((b) => b.addEventListener('click', async () => {
    const url = hookInput.value.trim();
    if (!url) { estado.textContent = 'Primero configura la URL del Deploy Hook (abajo).'; $('[data-cambios-txt]').textContent = 'Falta configurar la publicación: ve a la pestaña Publicar.'; return; }
    try {
      await fetch(url, { method: 'POST', mode: 'no-cors' }); // Vercel no devuelve CORS: la respuesta es opaca
      await setDoc(ajustes(), { ultima: serverTimestamp() }, { merge: true });
      estado.textContent = 'Publicación lanzada. En 1–3 minutos la web estará actualizada.';
      $('[data-cambios-txt]').textContent = 'Publicación lanzada. En 1–3 minutos los cambios estarán en la web.';
    } catch (err) { estado.textContent = mensajeError(err); }
  }));
}

// ---- Estadísticas de visitas (las guarda y resume la función /api/estadisticas) ----
type Lista = [string, number][];
type Est = { online: number; dias: { fecha: string; vistas: number; visitantes: number; repiten: number }[] } & Record<'paginas' | 'origenes' | 'paises' | 'dispositivos' | 'navegadores' | 'sistemas', Lista>;
/** Los datos se piden como mucho una vez al día por periodo y dispositivo; el resto del día salen de la copia guardada. */
const EST_GUARDADO = 'daniro-est-';
type EstGuardada = { dia: string; hora: number; datos: Est };
const hoyLocal = () => new Date().toLocaleDateString('en-CA');
const leerGuardada = (dias: string): EstGuardada | null => {
  try { const g = JSON.parse(localStorage.getItem(EST_GUARDADO + dias) || 'null'); return g?.dia === hoyLocal() && g.datos ? g : null; } catch { return null; }
};
const num = new Intl.NumberFormat('es-ES');
const nombrePais = (() => { try { const d = new Intl.DisplayNames(['es'], { type: 'region' }); return (c: string) => (c === '??' ? 'Desconocido' : d.of(c) ?? c); } catch { return (c: string) => c; } })();
const diaCorto = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const diaLargo = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const nombrePagina = (p: string) => (p === '/' ? 'Inicio' : p);
let ultimaEst: Est | null = null;

function conectarEstadisticas() {
  $('[data-est-dias]').addEventListener('change', () => cargarEstadisticas());
  $('[data-est-actualizar]').addEventListener('click', () => cargarEstadisticas(true));
  let ancho = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w !== ancho) { ancho = w; if (ultimaEst) pintarGrafica(ultimaEst); } }).observe($('[data-est-grafica]'));
}

let cargandoEst = false;
async function cargarEstadisticas(forzar = false) {
  if (cargandoEst) return;
  const dias = $<HTMLSelectElement>('[data-est-dias]').value;
  const err = $('[data-est-error]');
  const pintar = (g: EstGuardada) => {
    ultimaEst = g.datos;
    err.hidden = true;
    pintarEstadisticas(g.datos, g.hora);
    $('[data-est-meta]').textContent = `Datos de hoy a las ${new Date(g.hora).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}. Se piden una vez al día.`;
  };
  const guardada = forzar ? null : leerGuardada(dias);
  if (guardada) { pintar(guardada); return; }
  cargandoEst = true;
  const boton = $<HTMLButtonElement>('[data-est-actualizar]');
  boton.disabled = true;
  try {
    const token = await auth().currentUser?.getIdToken();
    const r = await fetch(`/api/estadisticas?dias=${dias}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
    const g: EstGuardada = { dia: hoyLocal(), hora: Date.now(), datos: j as Est };
    try { localStorage.setItem(EST_GUARDADO + dias, JSON.stringify(g)); } catch { /* sin almacenamiento: se pedirá otra vez la próxima vez */ }
    pintar(g);
  } catch (e) {
    err.textContent = `No se pudieron cargar las estadísticas: ${(e as Error).message}`;
    err.hidden = false;
  } finally { cargandoEst = false; boton.disabled = false; }
}

function pintarEstadisticas(d: Est, hora = Date.now()) {
  const visitantes = d.dias.reduce((n, x) => n + x.visitantes, 0);
  const vistas = d.dias.reduce((n, x) => n + x.vistas, 0);
  const repiten = d.dias.reduce((n, x) => n + x.repiten, 0);
  $('[data-est-visitantes]').textContent = num.format(visitantes);
  $('[data-est-vistas]').textContent = num.format(vistas);
  $('[data-est-ppv]').textContent = visitantes ? (vistas / visitantes).toLocaleString('es-ES', { maximumFractionDigits: 1 }) : '–';
  $('[data-est-rebote]').textContent = visitantes ? `${Math.round(((visitantes - repiten) / visitantes) * 100)} %` : '–';
  mostrar('[data-est-online]', true);
  const a = new Date(hora).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  $('[data-est-online-txt]').textContent = d.online === 1 ? `1 persona en la web a las ${a}` : `${num.format(d.online)} personas en la web a las ${a}`;
  pintarGrafica(d);
  const nombres: Record<string, (s: string) => string> = { paginas: nombrePagina, paises: nombrePais };
  root.querySelectorAll<HTMLElement>('[data-est-l]').forEach((ol) => {
    const campo = ol.dataset.estL as keyof Est;
    const lista = (d[campo] as Lista).slice(0, 10);
    const max = lista[0]?.[1] ?? 0;
    const nombre = nombres[campo] ?? ((s: string) => s);
    ol.innerHTML = lista.length
      ? lista.map(([k, v]) => `<li><span class="fondo" style="width:${Math.max(2, (v / max) * 100).toFixed(1)}%"></span><span class="nombre" title="${esc(nombre(k))}">${esc(nombre(k))}</span><span class="valor">${num.format(v)}</span></li>`).join('')
      : '<li class="vacio">Todavía no hay datos.</li>';
  });
}

/** Barras de visitantes por día: una serie, eje Y con líneas suaves y una etiqueta al pasar el ratón o tocar. */
function pintarGrafica(d: Est) {
  const caja = $('[data-est-grafica]');
  const tip = $('[data-est-tip]');
  const W = Math.max(280, caja.clientWidth), H = 220, izq = 34, abajo = 24, arriba = 8;
  const n = d.dias.length, plotW = W - izq, plotH = H - abajo - arriba;
  const maxV = Math.max(...d.dias.map((x) => x.visitantes), 0);
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, maxV / 3))));
  const paso = maxV <= 3 ? 1 : Math.ceil(maxV / 3 / mag) * mag;
  const tope = paso * 3;
  const y = (v: number) => arriba + plotH - (v / tope) * plotH;
  const ancho = plotW / n, hueco = Math.min(8, Math.max(2, ancho * 0.25)), bw = Math.max(2, Math.min(64, ancho - hueco));
  const r = Math.min(4, bw / 2);
  const cadaEtiqueta = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))));
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Visitantes por día">`;
  for (let i = 0; i <= 3; i++) {
    const v = paso * i, yy = y(v);
    s += `<line class="reja" x1="${izq}" x2="${W}" y1="${yy}" y2="${yy}"/><text class="eje" x="${izq - 8}" y="${yy + 4}" text-anchor="end">${num.format(v)}</text>`;
  }
  d.dias.forEach((x, i) => {
    const x0 = izq + i * ancho + (ancho - bw) / 2, alto = (x.visitantes / tope) * plotH, top = arriba + plotH - alto;
    s += `<rect class="zona" data-i="${i}" x="${izq + i * ancho}" y="${arriba}" width="${ancho}" height="${plotH}"/>`;
    s += alto > 0
      ? `<path class="barra-d" data-b="${i}" d="M${x0} ${arriba + plotH}V${top + Math.min(r, alto)}q0 ${-Math.min(r, alto)} ${r} ${-Math.min(r, alto)}h${bw - 2 * r}q${r} 0 ${r} ${Math.min(r, alto)}V${arriba + plotH}Z"/>`
      : `<rect class="barra-d" data-b="${i}" x="${x0}" y="${arriba + plotH - 1}" width="${bw}" height="1" opacity="0.35"/>`;
    if (i % cadaEtiqueta === 0) s += `<text class="eje" x="${x0 + bw / 2}" y="${H - 6}" text-anchor="middle">${diaCorto(x.fecha)}</text>`;
  });
  caja.innerHTML = `${s}</svg>`;

  const mostrarTip = (i: number) => {
    const x = d.dias[i];
    caja.querySelectorAll('.barra-d.activa').forEach((b) => b.classList.remove('activa'));
    caja.querySelector(`[data-b="${i}"]`)?.classList.add('activa');
    tip.innerHTML = `<strong>${diaLargo(x.fecha)}</strong><br>${num.format(x.visitantes)} ${x.visitantes === 1 ? 'visitante' : 'visitantes'} · ${num.format(x.vistas)} ${x.vistas === 1 ? 'página' : 'páginas'}`;
    tip.hidden = false;
    const fig = caja.parentElement!.getBoundingClientRect(), svg = caja.getBoundingClientRect();
    const cx = svg.left - fig.left + izq + (i + 0.5) * ancho;
    tip.style.left = `${Math.min(Math.max(cx, 90), fig.width - 90)}px`;
    tip.style.top = `${svg.top - fig.top + y(x.visitantes)}px`;
  };
  caja.querySelectorAll<SVGRectElement>('.zona').forEach((z) => {
    z.addEventListener('pointerenter', () => mostrarTip(Number(z.dataset.i)));
    z.addEventListener('pointerdown', () => mostrarTip(Number(z.dataset.i)));
  });
  caja.querySelector('svg')!.addEventListener('pointerleave', (e) => {
    if ((e as PointerEvent).pointerType !== 'mouse') return;
    tip.hidden = true;
    caja.querySelectorAll('.barra-d.activa').forEach((b) => b.classList.remove('activa'));
  });
}
