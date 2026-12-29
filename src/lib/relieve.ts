// Dibujo de la Foto personalizada en relieve: la foto del cliente pasa a una placa de 23 × 24 cm con dos capas en relieve, y la peana es opcional.
// data-paso="foto" | "capa1" | "capa2" enseña cómo se hace; data-peana="si" | "no" pone o quita la peana. Los colores van en el propio SVG.
// Los precios (sola y con peana) se cambian en el panel («Tamaños con precio propio»).

/** ¿La opción elegida lleva peana? "Con peana" → sí; "Solo la foto" o "Sin peana" → no. */
export const llevaPeana = (nombre: string) => /\bcon\b.*\bpeana\b/i.test(nombre);

const ANCHO = 460, ALTO = 480;
type P = [number, number];

/** Azar con semilla: el dibujo sale siempre igual. */
function azar(semilla: number) {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dentro = ([x, y]: P, pol: P[]) => {
  let si = false;
  for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) {
    const [xi, yi] = pol[i], [xj, yj] = pol[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) si = !si;
  }
  return si;
};
const elipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;

// Un perro de frente (inventado, no es el de ningún cliente): orejas, cabeza y pecho
const OREJA_I: P[] = [[104, 178], [92, 118], [98, 62], [116, 34], [150, 52], [184, 88], [204, 122], [150, 170]];
const OREJA_D: P[] = OREJA_I.map(([x, y]): P => [ANCHO - x, y]).reverse(); // al revés para que las dos giren igual y no se resten al pintar
const CABEZA: P[] = [[112, 176], [128, 134], [168, 108], [230, 98], [292, 108], [332, 134], [348, 176], [350, 226], [338, 278], [312, 322], [272, 350], [230, 358], [188, 350], [148, 322], [122, 278], [110, 226]];
const CUERPO: P[] = [[150, 310], [310, 310], [342, 356], [362, 410], [370, 456], [90, 456], [98, 410], [118, 356]];

/** Hacia dónde va el pelo en cada punto. */
function rumbo(x: number, y: number): number {
  if (dentro([x, y], OREJA_I) && !dentro([x, y], CABEZA)) return Math.atan2(-90, -28);
  if (dentro([x, y], OREJA_D) && !dentro([x, y], CABEZA)) return Math.atan2(-90, 28);
  if (y > 340) return Math.atan2(80, (x - 230) * 0.34 + 14 * Math.sin(y / 21));
  // En la cabeza sale del entrecejo: hacia arriba en la frente, hacia los lados en las mejillas y hacia abajo en el morro
  const dx = x - 230, dy = y - 204;
  return Math.atan2(dy + (Math.abs(dx) > 40 ? Math.abs(dx) * 0.42 : 14 * Math.sign(dy || 1)), dx * 1.05);
}

/** Mechón: una hoja curvada y acabada en punta, que empieza en (x, y). */
function mechon(x: number, y: number, a: number, largo: number, grosor: number, curva: number) {
  const fx = Math.cos(a) * largo, fy = Math.sin(a) * largo, nx = -Math.sin(a), ny = Math.cos(a);
  const r = (n: number) => Math.round(n);
  const c1 = curva + grosor, c2 = curva - grosor;
  return `M${r(x)} ${r(y)}q${r(fx * 0.5 + nx * c1)} ${r(fy * 0.5 + ny * c1)} ${r(fx)} ${r(fy)}q${r(-fx * 0.5 + nx * c2)} ${r(-fy * 0.5 + ny * c2)} ${r(-fx)} ${r(-fy)}`;
}

/** Contorno con el pelo asomando por fuera. */
function contorno(pol: P[], z: () => number, abajo = false) {
  const pts: string[] = [];
  const cx = pol.reduce((s, p) => s + p[0], 0) / pol.length, cy = pol.reduce((s, p) => s + p[1], 0) / pol.length;
  pol.forEach((p, i) => {
    const q = pol[(i + 1) % pol.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(2, Math.round(l / 9));
    for (let k = 0; k < n; k++) {
      const t = k / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, d = Math.hypot(x - cx, y - cy) || 1;
      const s = k % 2 ? 5 + z() * 8 : -2 - z() * 3;
      pts.push(`${Math.round(x + ((x - cx) / d) * s)} ${Math.round(Math.min(ALTO - 16, y + ((y - cy) / d) * s + (abajo && k % 2 ? 5 : 0)))}`);
    }
  });
  return `M${pts.join('L')}Z`;
}

const OJOS: P[] = [[182, 196], [278, 196]];
const cerca = (x: number, y: number) => {
  if (OJOS.some(([ox, oy]) => elipse(x, y, ox, oy, 25, 21) < 1)) return true; // ojos
  if (elipse(x, y, 230, 256, 32, 25) < 1) return true; // nariz
  return elipse(x, y, 230, 306, 40, 9) < 1; // boca
};

/** Cuánto pelo claro cae en cada zona, de 0 a 1. */
function claro(x: number, y: number) {
  if (cerca(x, y)) return 0;
  const m = Math.abs(x - 230);
  if (y > 340) return m < 58 ? 0.95 : 0.42; // pecho
  if (!dentro([x, y], CABEZA)) return m > 112 ? 0.9 : 0.22; // orejas: el borde sí, el hueco casi no
  if (OJOS.some(([ox, oy]) => elipse(x, y, ox, oy, 38, 33) < 1) && y > 186) return 0.25;
  if (y < 180) return m < 9 ? 0.25 : 1; // frente y cejas
  if (y > 322) return 0.35; // sombra bajo la barbilla
  return m < 74 ? 0.95 : 0.7; // morro y mejillas
}

/** Los textos del dibujo en el idioma de la página. */
export const textosRelieve = (t: (es: string, en: string, fr: string) => string) => ({ foto: t('TU FOTO', 'YOUR PHOTO', 'VOTRE PHOTO'), nombre: t('Tu nombre', 'Your name', 'Votre nom') });

let hecho: { gris: string; surcos: string; claros: string } | null = null;
function perro() {
  if (hecho) return hecho;
  const z = azar(27);
  const zonas = [OREJA_I, OREJA_D, CABEZA, CUERPO];
  const enPerro = (p: P) => zonas.some((q) => dentro(p, q));
  const gris = [contorno(CUERPO, z, true), contorno(OREJA_I, z), contorno(OREJA_D, z), contorno(CABEZA, z)].join('');
  let surcos = '', claros = '';
  // Rejilla con algo de azar: reparte los mechones sin huecos ni montones
  const barrer = (paso: number, f: (x: number, y: number) => void) => {
    for (let y = 34, fila = 0; y < ALTO - 22; y += paso, fila++) for (let x = 80 + (fila % 2) * paso * 0.5; x < 382; x += paso) f(x + (z() - 0.5) * paso * 0.9, y + (z() - 0.5) * paso * 0.9);
  };
  barrer(25, (x, y) => {
    if (!enPerro([x, y]) || cerca(x, y)) return;
    surcos += mechon(x, y, rumbo(x, y) + (z() - 0.5) * 0.5, 24 + z() * 16, 2.6 + z() * 1.8, (z() - 0.5) * 9);
  });
  barrer(14.5, (x, y) => {
    if (!enPerro([x, y]) || z() > claro(x, y)) return;
    const a = rumbo(x, y) + (z() - 0.5) * 0.42, l = (y > 340 ? 30 : 22) + z() * 14;
    // Que la punta no tape los ojos, la nariz ni la boca, ni se salga de la placa
    const px = x + Math.cos(a) * l, py = y + Math.sin(a) * l;
    if (cerca(px, py) || cerca((x + px) / 2, (y + py) / 2) || py > ALTO - 14 || py < 14) return;
    claros += mechon(x, y, a, l, 3.6 + z() * 3, (x < 230 ? -1 : 1) * (2 + z() * 6));
  });
  return (hecho = { gris, surcos, claros });
}


/** Sitio del perro en la placa: deja hueco arriba a la izquierda para el nombre y abajo para la peana. */
const PERRO = 'translate(66 36) scale(0.87)';

/** Placa con el perro en relieve. `foto` y `nombre` son los textos de la foto y de la placa. */
export function svgRelieve(conPeana: boolean, titulo: string, { foto = 'TU FOTO', nombre = 'Tu nombre' } = {}) {
  const { gris, surcos, claros } = perro();
  const huella = (x: number) => `<g transform="translate(${x} 14)"><ellipse cy="4" rx="6" ry="4.6"/><circle cx="-7" cy="-2" r="2.3"/><circle cx="-2.6" cy="-5.4" r="2.4"/><circle cx="2.6" cy="-5.4" r="2.4"/><circle cx="7" cy="-2" r="2.3"/></g>`;
  const cara = `${OJOS.map(([x, y]) => `<circle class="rel-luz" cx="${x + 5}" cy="${y - 5}" r="3.6"/>`).join('')}<path class="rel-luz" d="M218 246q12-7 24 0q-12-2-24 0"/>`;
  return `<svg class="rel" viewBox="0 0 560 620" role="img" aria-label="${titulo}" data-paso="capa2" data-peana="${conPeana ? 'si' : 'no'}">
    <style>
      .rel .rel-suelo { fill: rgb(255 255 255 / 0.1); }
      .rel .rel-placa { fill: #1d0306; }
      .rel .rel-canto { fill: #3c0a14; }
      .rel .rel-hueco { fill: #1d0306; }
      .rel .rel-gris { fill: #b98a8b; }
      .rel .rel-claro, .rel .rel-luz { fill: #fbf4f2; }
      .rel .rel-sombra { fill: #000; opacity: 0.45; }
      .rel .rel-nombre { fill: #fbf4f2; font: italic 700 31px var(--font-display, Montserrat, sans-serif); letter-spacing: -0.02em; }
      .rel .rel-papel { fill: #fbf4f2; }
      .rel .rel-cielo { fill: #e9c9c6; }
      .rel .rel-pelo { fill: #a5644f; }
      .rel .rel-pelo2 { fill: #f3dccb; }
      .rel .rel-ojo { fill: #1d0306; }
      .rel .rel-pie { fill: #6b1222; font: 700 27px var(--font-display, Montserrat, sans-serif); letter-spacing: 0.06em; }
      .rel .rel-base { fill: #dfb4b1; }
      .rel .rel-base2 { fill: #c98f92; }
      .rel .rel-huellas { fill: #6b1222; }
      .rel .rel-todo, .rel .rel-peana, .rel .rel-foto { transition: transform 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease; }
      .rel .rel-c1, .rel .rel-c2 { clip-path: inset(-4% -4% -4% -4%); transition: clip-path 760ms cubic-bezier(0.45, 0, 0.2, 1); }
      .rel[data-paso="foto"] .rel-c1, .rel[data-paso="foto"] .rel-c2, .rel[data-paso="capa1"] .rel-c2 { clip-path: inset(104% -4% -4% -4%); }
      .rel .rel-todo { transform: translate(50px, 90px); }
      .rel[data-peana="si"] .rel-todo { transform: translate(50px, 48px); }
      .rel .rel-peana { transform: translate(70px, 566px); opacity: 0; }
      .rel[data-peana="si"] .rel-peana { transform: translate(70px, 514px); opacity: 1; }
      .rel .rel-foto { transform: translate(280px, 250px) rotate(6deg) scale(0.86); opacity: 0; }
      .rel[data-paso="foto"] .rel-foto { transform: translate(280px, 318px) rotate(-4deg); opacity: 1; }
      @media (prefers-reduced-motion: reduce) { .rel g { transition: none !important; } }
    </style>
    <rect class="rel-suelo" x="20" y="570" width="520" height="12" rx="6"/>
    <g class="rel-todo">
      <rect class="rel-canto" x="5" y="-4" width="${ANCHO}" height="${ALTO + 4}" rx="4"/>
      <rect class="rel-placa" width="${ANCHO}" height="${ALTO}" rx="4"/>
      <g class="rel-c1"><g transform="${PERRO}">
        <path class="rel-sombra" transform="translate(3 4)" d="${gris}"/>
        <path class="rel-gris" d="${gris}"/>
        <path class="rel-hueco" d="${surcos}"/>
        ${OJOS.map(([x, y]) => `<ellipse class="rel-hueco" cx="${x}" cy="${y}" rx="19" ry="16"/>`).join('')}
        <path class="rel-hueco" d="M204 248C204 234 256 234 256 248C256 264 240 274 230 276C220 274 204 264 204 248ZM227 272h6v22h-6ZM192 296C206 308 222 306 230 294C238 306 254 308 268 296C262 318 244 320 230 312C216 320 198 318 192 296Z"/>
      </g></g>
      <g class="rel-c2"><g transform="${PERRO}">
        <path class="rel-sombra" transform="translate(2.5 3)" d="${claros}"/>
        <path class="rel-claro" d="${claros}"/>
        ${cara}</g>
        <text class="rel-nombre" x="20" y="46">${nombre}</text>
      </g>
    </g>
    <g class="rel-peana">
      <path class="rel-base2" d="M0 14 Q0 0 14 0 H406 Q420 0 420 14 V30 H0 Z"/>
      <rect class="rel-base" y="14" width="420" height="42" rx="9"/>
      <rect class="rel-base" x="34" y="-14" width="44" height="34" rx="4"/><rect class="rel-base" x="342" y="-14" width="44" height="34" rx="4"/>
      <g class="rel-huellas" transform="translate(0 20)">${[110, 160, 210, 260, 310].map(huella).join('')}</g>
    </g>
    <g class="rel-foto">
      <rect class="rel-sombra" x="-150" y="-178" width="306" height="366" rx="6"/>
      <rect class="rel-papel" x="-156" y="-186" width="306" height="366" rx="6"/>
      <rect class="rel-cielo" x="-134" y="-164" width="262" height="272" rx="3"/>
      <g transform="translate(-3 -36) scale(0.7) translate(-230 -218)">
        <path class="rel-pelo" d="M104 178C84 110 96 40 116 34C140 38 176 78 200 104C220 98 240 98 260 104C284 78 320 38 344 34C364 40 376 110 356 178C366 236 340 300 312 330C340 350 356 390 362 423H98C104 390 120 350 148 330C120 300 94 236 104 178Z"/>
        <path class="rel-pelo2" d="M230 118C246 150 246 190 262 214C292 232 290 292 268 316C262 340 268 390 290 423H170C192 390 198 340 192 316C170 292 168 232 198 214C214 190 214 150 230 118Z"/>
        <circle class="rel-ojo" cx="182" cy="196" r="14"/><circle class="rel-ojo" cx="278" cy="196" r="14"/>
        <path class="rel-ojo" d="M204 248C204 234 256 234 256 248C256 264 240 274 230 276C220 274 204 264 204 248Z"/>
        <path d="M230 274V292M200 296C210 312 226 308 230 292C234 308 250 312 260 296" fill="none" stroke="#1d0306" stroke-width="6" stroke-linecap="round"/>
        <circle class="rel-luz" cx="187" cy="191" r="4"/><circle class="rel-luz" cx="283" cy="191" r="4"/>
      </g>
      <text class="rel-pie" x="-3" y="156" text-anchor="middle">${foto}</text>
    </g>
  </svg>`;
}
