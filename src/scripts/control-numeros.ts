// Vista «Números» del Control: totales del año, mes a mes, beneficio por hora y dónde se vende.
import { esc } from '../lib/estados';
import { agrupar, beneficio, hoy, resumir, sinCobrar, vendidos, type Encargo, type Resumen } from '../lib/control';
import { cuantos, eur, eur2, htmlKpis, masMes, mesCorto, mesLargo, n0, pct } from '../lib/control-textos';

/** Devuelve la función que pinta los números con los encargos de ese momento. */
export function crearNumeros(caja: HTMLElement, leer: () => Encargo[], nombreCat: (s: string) => string) {
  let anio = hoy().slice(0, 4), ancho = 0;

  function pintar() {
    const encargos = leer(), todas = vendidos(encargos), esteMes = hoy().slice(0, 7), anioActual = esteMes.slice(0, 4);
    const anios = [...new Set([...todas.map((e) => e.fecha.slice(0, 4)), anioActual])].sort().reverse();
    if (!anios.includes(anio)) anio = anios[0];
    const entre = (prefijo: string) => todas.filter((e) => e.fecha.startsWith(prefijo));
    const v = entre(anio), r = resumir(v), meses = agrupar(v, (e) => e.fecha.slice(0, 7)).sort(([a], [b]) => a.localeCompare(b));
    const mes = resumir(entre(esteMes)), mesAntes = masMes(esteMes, -1), antes = resumir(entre(mesAntes)), previo = resumir(entre(String(Number(anio) - 1)));
    const p = sinCobrar(encargos), sin = p.filter((e) => e.precio == null).length;
    const actual = anio === anioActual;

    const barras = (ls: { t: string; n: number; valor: string; x: number }[]) => {
      const max = Math.max(...ls.map((l) => l.x), 0.0001);
      return `<ul class="ctl-barras">${ls.map((l) => `<li><span>${esc(l.t)} <small>${cuantos(l.n, 'venta', 'ventas')}</small></span><b>${l.valor}</b><span class="pista"><i style="width:${(Math.max(0, l.x / max) * 100).toFixed(1)}%"></i></span></li>`).join('')}</ul>`;
    };
    const tipos = agrupar(v.filter((e) => e.horas && beneficio(e) != null), (e) => e.tipo).sort((a, b) => b[1].porHora! - a[1].porHora!);
    const canales = agrupar(v, (e) => e.canal).sort((a, b) => b[1].ingresos - a[1].ingresos);

    caja.innerHTML = `<div class="ctl-num">
      ${anios.length > 1 ? `<label class="ctl-num__anio">Año <select class="select" data-ctl-anio>${anios.map((a) => `<option ${a === anio ? 'selected' : ''}>${a}</option>`).join('')}</select></label>` : `<h2>${anio}</h2>`}
      <dl class="ctl-kpis">${htmlKpis([
        ...(actual ? [['Cobrado este mes', eur(mes.ingresos), `${mesCorto(mesAntes)}: ${eur(antes.ingresos)}`], ['Beneficio este mes', eur(mes.beneficio), mes.margen == null ? '' : `margen ${pct(mes.margen)}`]] as [string, string, string][] : []),
        [`Cobrado en ${anio}`, eur(r.ingresos), previo.n ? `${Number(anio) - 1}: ${eur(previo.ingresos)}` : cuantos(r.n, 'venta', 'ventas')],
        [`Beneficio en ${anio}`, eur(r.beneficio), previo.n ? `${Number(anio) - 1}: ${eur(previo.beneficio)}` : r.margen == null ? '' : `margen ${pct(r.margen)}`],
        ['Por cobrar', eur(resumir(p).ingresos), [cuantos(p.length, 'pendiente', 'pendientes'), sin ? `${sin} sin precio` : ''].filter(Boolean).join(', ')],
        ['Media por venta', r.n ? `${eur2(r.ingresos / r.n)} €` : '–', r.n ? `ganas ${eur2(r.beneficio / r.n)} €` : ''],
      ])}</dl>
      ${v.length ? `<figure class="ctl-bloque"><h3>Mes a mes</h3>
        <p class="ctl-leyenda"><span><i></i>Beneficio</span><span><i class="c"></i>Costes</span><span>Media de ${eur(r.ingresos / meses.length)} al mes, contando los meses con ventas</span></p>
        <div class="ctl-graf" data-ctl-graf></div><div class="ctl-tip" data-ctl-tip hidden></div></figure>
      <div class="ctl-dos">
        <section class="ctl-bloque"><h3>Beneficio por hora de impresión</h3><p class="ctl-nota">Lo que deja cada hora de máquina según la pieza.</p>${barras(tipos.map(([t, x]) => ({ t: nombreCat(t), n: x.n, valor: `${eur2(x.porHora)} €/h`, x: x.porHora! })))}</section>
        <section class="ctl-bloque"><h3>Dónde vendes</h3><p class="ctl-nota">Lo cobrado en cada sitio.</p>${barras(canales.map(([t, x]) => ({ t, n: x.n, valor: `${eur(x.ingresos)} · ${pct(r.ingresos ? x.ingresos / r.ingresos : 0)}`, x: x.ingresos })))}</section>
      </div>` : `<p class="ctl-nota">No hay ventas en ${anio}.</p>`}</div>`;
    if (v.length) grafica(meses, actual ? esteMes : `${anio}-12`);
  }

  /** Una barra por mes: beneficio abajo y costes encima, con el total escrito. */
  function grafica(meses: [string, Resumen][], hasta: string) {
    const g = caja.querySelector<HTMLElement>('[data-ctl-graf]')!, tip = caja.querySelector<HTMLElement>('[data-ctl-tip]')!;
    const W = Math.max(240, g.clientWidth), H = 240, izq = 44, abajo = 26, arriba = 22;
    const de = new Map(meses), lista: string[] = [], ultimo = meses.at(-1)![0], fin = hasta > ultimo ? hasta : ultimo;
    for (let m = meses[0][0]; m <= fin; m = masMes(m, 1)) lista.push(m);
    const max = Math.max(...meses.map(([, r]) => r.ingresos), 1), mag = 10 ** Math.floor(Math.log10(max / 4)), paso = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k * 4 >= max)!;
    const techo = Math.ceil(max / paso) * paso, alto = H - arriba - abajo, y = (v: number) => arriba + alto - (v / techo) * alto;
    const an = (W - izq) / lista.length, bw = Math.min(56, an * 0.62);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Ingresos por mes: ${lista.map((m) => `${mesLargo(m)}, ${eur(de.get(m)?.ingresos ?? 0)}`).join('; ')}`)}">`;
    for (let i = 0; i * paso <= techo + 0.001; i++) s += `<line class="reja" x1="${izq}" x2="${W}" y1="${y(i * paso)}" y2="${y(i * paso)}"/><text x="${izq - 8}" y="${y(i * paso) + 4}" text-anchor="end">${n0.format(i * paso)}</text>`;
    lista.forEach((m, i) => {
      const r = de.get(m), cx = izq + (i + 0.5) * an, x = cx - bw / 2;
      if (r) {
        const ben = Math.max(0, Math.min(r.beneficio, r.ingresos)), yb = y(ben), yt = y(r.ingresos), k = Math.min(4, Math.max(0, yb - yt - 2));
        s += `<path class="b" d="M${x} ${y(0)}V${yb}h${bw}V${y(0)}Z"/>`;
        if (yb - yt > 2) s += `<path class="c" d="M${x} ${yb - 2}V${yt + k}q0 ${-k} ${k} ${-k}h${bw - 2 * k}q${k} 0 ${k} ${k}V${yb - 2}Z"/>`;
        s += `<text class="tot" x="${cx}" y="${yt - 7}" text-anchor="middle">${n0.format(Math.round(r.ingresos))}</text>`;
      }
      s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${mesCorto(m)}</text><rect class="zona" data-m="${m}" data-x="${cx}" x="${izq + i * an}" y="0" width="${an}" height="${H}"/>`;
    });
    g.innerHTML = `${s}</svg>`;
    const ver = (z: SVGElement) => {
      const r = de.get(z.dataset.m!) ?? resumir([]);
      tip.innerHTML = `<strong>${mesLargo(z.dataset.m!)}</strong><br>${cuantos(r.n, 'venta', 'ventas')} · ${eur(r.ingresos)}<br>beneficio ${eur(r.beneficio)} · costes ${eur(r.costes)}`;
      tip.hidden = false;
      const fig = g.parentElement!.getBoundingClientRect(), svg = g.getBoundingClientRect();
      tip.style.left = `${Math.min(Math.max(svg.left - fig.left + Number(z.dataset.x), 115), fig.width - 115)}px`;
      tip.style.top = `${svg.top - fig.top + y(r.ingresos) - 14}px`;
    };
    g.querySelectorAll<SVGElement>('.zona').forEach((z) => { z.addEventListener('pointerenter', () => ver(z)); z.addEventListener('pointerdown', () => ver(z)); });
    g.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') tip.hidden = true; });
  }

  caja.addEventListener('change', (e) => {
    const s = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-ctl-anio]');
    if (s) { anio = s.value; pintar(); caja.querySelector<HTMLElement>('[data-ctl-anio]')?.focus(); }
  });
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== ancho) { ancho = w; pintar(); } }).observe(caja);
  return pintar;
}
