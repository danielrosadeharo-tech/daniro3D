// Dibujo y opciones de la Cajonera para aviario: 16 o 32 cajones numerados (u otro número, a consultar) y anillero opcional.
// data-sel="16" | "32" | "otro" y data-anillero="si" | "no" en el <svg> cambian el dibujo con animación; los colores van en el propio SVG.
// Los precios de 16 y 32 cajones se cambian en el panel («Tamaños con precio propio»); lo que suma el anillero, aquí.

/** Lo que suma el anillero al precio de la cajonera. */
export const PRECIO_ANILLERO = 20;

export type SelCajonera = '16' | '32' | 'otro';

/** "16 cajones" → 16, "32 cajones" → 32; cualquier otra opción → otro. */
export const selDeCajones = (nombre: string): SelCajonera => (/^\s*16\b/.test(nombre) ? '16' : /^\s*32\b/.test(nombre) ? '32' : 'otro');

const ANCHO = 280, ALTO = 236, X = 270, PIE = 770;

/** Cajón de 62 × 50: el hueco, el frente con la boca rebajada, la chapa con su número y el asa de media luna. */
function cajon(x: number, y: number, n: number) {
  return `<g transform="translate(${x} ${y})">
    <rect class="caj-hueco" width="62" height="50"/>
    <path class="caj-claro" d="M0 0 C14 9 48 9 62 0 V50 H0 Z"/>
    <rect class="caj-hueco" x="18" y="12" width="26" height="21" rx="2.5"/>
    <text class="caj-num" x="31" y="28" text-anchor="middle">${n}</text>
    <path class="caj-asa" d="M14 38 H48 C46 46 39 49 31 49 C23 49 16 46 14 38 Z"/>
  </g>`;
}

/** Módulo de 16 cajones (4 × 4) numerados a partir de `desde`. */
function modulo(desde: number) {
  const cajones = Array.from({ length: 16 }, (_, i) => cajon(7 + (i % 4) * 68, 9 + Math.floor(i / 4) * 56, desde + i)).join('');
  return `<rect class="caj-marco" width="${ANCHO}" height="${ALTO}" rx="4"/>${cajones}`;
}

/** Respaldo con el pájaro calado y el cartel con el nombre del aviario; se apoya en y = 0. */
const cabecera = (nombre: string) => `
  <path class="caj-marco" d="M26 -30 C26 -92 78 -118 140 -118 C202 -118 254 -92 254 -30 Z"/>
  <path class="caj-hueco" d="M96 -62 L112 -68 C119 -72 126 -74 133 -75 C126 -84 123 -94 124 -106 C138 -101 149 -91 155 -79 C160 -85 169 -87 176 -82 L188 -77 L177 -73 C173 -61 158 -54 141 -55 C129 -56 118 -60 109 -61 L98 -55 Z"/>
  <path class="caj-hueco" d="M54 -62 a6 6 0 1 1 10 0 v12 h-10 Z M216 -62 a6 6 0 1 1 10 0 v12 h-10 Z"/>
  <rect class="caj-claro" y="-38" width="${ANCHO}" height="38" rx="4"/>
  <text class="caj-nombre" x="${ANCHO / 2}" y="-11" text-anchor="middle">${nombre}</text>`;

/** Anillero: caja abierta con varillas para las anillas, pegada al lado derecho de la cajonera. */
function anillero() {
  const varillas = [18, 34, 50, 66].map((x, i) => `<rect class="caj-claro" x="${x - 1.5}" y="16" width="3" height="112" rx="1.5"/>${[0, 1, 2].slice(0, 3 - (i % 2)).map((k) => `<rect class="caj-asa" x="${x - 5.5}" y="${118 - k * 9}" width="11" height="6" rx="3"/>`).join('')}`).join('');
  return `<rect class="caj-marco" width="84" height="196" rx="4"/><rect class="caj-hueco" x="7" y="8" width="70" height="122" rx="2"/>
    ${varillas}
    <rect class="caj-claro" y="128" width="84" height="68" rx="4"/>
    <g class="caj-aros"><circle cx="30" cy="162" r="13"/><circle cx="54" cy="162" r="13"/></g>`;
}

export function svgCajonera(sel: SelCajonera, conAnillero: boolean, titulo: string, nombre = 'TU AVIARIO') {
  return `<svg class="caj" viewBox="140 150 540 660" role="img" aria-label="${titulo}" data-sel="${sel}" data-anillero="${conAnillero ? 'si' : 'no'}">
    <style>
      .caj .caj-suelo { fill: rgb(255 255 255 / 0.1); }
      .caj .caj-marco { fill: #dfb4b1; }
      .caj .caj-claro { fill: #fbf4f2; }
      .caj .caj-hueco { fill: #6b1222; }
      .caj .caj-asa { fill: #c98f92; }
      .caj .caj-aros { fill: none; stroke: #6b1222; stroke-width: 5; }
      .caj text { font-family: var(--font-display, Montserrat, sans-serif); font-weight: 800; }
      .caj .caj-num { fill: #fbf4f2; font-size: 16px; }
      .caj .caj-nombre { fill: #6b1222; font-size: 22px; letter-spacing: 0.04em; }
      .caj .caj-otro rect { fill: none; stroke: #fbf4f2; stroke-width: 4; stroke-dasharray: 12 10; stroke-linecap: round; }
      .caj .caj-otro text { fill: #fbf4f2; font-size: 120px; }
      .caj .caj-todo, .caj .caj-m1, .caj .caj-m2, .caj .caj-otro, .caj .caj-ani { transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease; }
      .caj .caj-m1 { transform: translate(${X}px, ${PIE - ALTO}px); }
      .caj .caj-m2, .caj .caj-otro { transform: translate(${X}px, ${PIE - ALTO}px); opacity: 0; }
      .caj:not([data-sel="16"]) .caj-m1 { transform: translate(${X}px, ${PIE - 2 * ALTO}px); }
      .caj[data-sel="32"] .caj-m2, .caj[data-sel="otro"] .caj-otro { opacity: 1; }
      .caj .caj-ani { transform: translate(${X + ANCHO + 46}px, ${PIE - 196}px); opacity: 0; }
      .caj[data-anillero="si"] .caj-ani { transform: translate(${X + ANCHO}px, ${PIE - 196}px); opacity: 1; }
      .caj[data-anillero="si"] .caj-todo { transform: translate(-42px, 0); }
      @media (prefers-reduced-motion: reduce) { .caj g { transition: none !important; } }
    </style>
    <rect class="caj-suelo" x="170" y="${PIE}" width="480" height="12" rx="6"/>
    <g class="caj-todo">
      <g class="caj-ani">${anillero()}</g>
      <g class="caj-m2">${modulo(17)}</g>
      <g class="caj-otro"><rect x="3" y="7" width="${ANCHO - 6}" height="${ALTO - 10}" rx="6"/><text x="${ANCHO / 2}" y="163" text-anchor="middle" data-otro-n>?</text></g>
      <g class="caj-m1">${cabecera(nombre)}${modulo(1)}</g>
    </g>
  </svg>`;
}
