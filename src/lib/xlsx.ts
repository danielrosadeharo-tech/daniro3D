// Leer y escribir .xlsx sencillos en el navegador (un .xlsx es un zip con XML dentro). Se carga solo al importar o bajar el Excel.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import type { Celda } from './control';

const hijos = (n: Document | Element, tag: string) => [...n.getElementsByTagNameNS('*', tag)];
const columna = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Filas de la hoja pedida (o de la primera): números como número y el resto como texto. Las fechas llegan como número de serie. */
export function leerXlsx(datos: ArrayBuffer, hoja: string): unknown[][] {
  let zip: Record<string, Uint8Array>;
  try { zip = unzipSync(new Uint8Array(datos)); } catch { throw new Error('Ese archivo no es un Excel (.xlsx).'); }
  const xml = (ruta: string) => (zip[ruta] ? new DOMParser().parseFromString(strFromU8(zip[ruta]), 'application/xml') : null);
  const libro = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels');
  if (!libro || !rels) throw new Error('Ese archivo no es un Excel (.xlsx).');
  const hojas = hijos(libro, 'sheet');
  const h = hojas.find((s) => s.getAttribute('name')?.trim().toLowerCase() === hoja.toLowerCase()) ?? hojas[0];
  const rid = [...h.attributes].find((a) => a.localName === 'id' && a.name !== 'sheetId')?.value;
  const destino = hijos(rels, 'Relationship').find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') ?? '';
  const doc = xml(destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`);
  if (!doc) throw new Error('No se puede leer la hoja del Excel.');
  const textos = hijos(xml('xl/sharedStrings.xml') ?? doc, 'si').map((si) => hijos(si, 't').map((t) => t.textContent).join(''));
  const filas: unknown[][] = [];
  for (const c of hijos(doc, 'c')) {
    const ref = c.getAttribute('r') ?? '';
    const t = c.getAttribute('t');
    const v = hijos(c, 'v')[0]?.textContent ?? null;
    const valor = t === 'inlineStr' ? hijos(c, 't').map((x) => x.textContent).join('') : v == null || t === 'e' ? null : t === 's' ? textos[Number(v)] : t === 'str' ? v : Number(v);
    if (valor == null || valor === '') continue;
    (filas[Number(ref.replace(/\D/g, '')) - 1] ??= [])[columna(ref)] = valor;
  }
  return [...filas].map((f) => f ?? []);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const letra = (i: number): string => (i >= 26 ? letra(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const ESTILO = { cab: 1, fecha: 2, eur: 3, pct: 4 };

/** Crea un .xlsx con una hoja por entrada; la primera fila queda fija y con filtro. */
export function crearXlsx(hojas: { nombre: string; filas: Celda[][]; anchos?: number[] }[]): Blob {
  const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PK = 'http://schemas.openxmlformats.org/package/2006';
  const celda = (c: Celda, r: number, i: number) => {
    const ref = `${letra(i)}${r + 1}`, s = c.s ? ` s="${ESTILO[c.s]}"` : '';
    if (c.v == null || c.v === '') return c.s ? `<c r="${ref}"${s}/>` : '';
    if (c.s === 'fecha') return `<c r="${ref}"${s}><v>${(Date.parse(`${c.v}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 864e5}</v></c>`;
    return typeof c.v === 'number' ? `<c r="${ref}"${s}><v>${c.v}</v></c>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
  };
  const archivos: Record<string, string> = {
    '[Content_Types].xml': `${cab}<Types xmlns="${PK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${cab}<Relationships xmlns="${PK}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${cab}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${hojas.map((h, i) => `<sheet name="${esc(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${cab}<Relationships xmlns="${PK}/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${cab}<styleSheet xmlns="${NS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2E5B44"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="165" applyNumberFormat="1"/><xf xfId="0" numFmtId="9" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  };
  hojas.forEach((h, i) => {
    const ult = letra(h.filas[0].length - 1);
    archivos[`xl/worksheets/sheet${i + 1}.xml`] = `${cab}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"${i ? '' : ' tabSelected="1"'}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${h.filas[0].map((_, k) => `<col min="${k + 1}" max="${k + 1}" width="${h.anchos?.[k] ?? 14}" customWidth="1"/>`).join('')}</cols><sheetData>${h.filas.map((f, r) => `<row r="${r + 1}">${f.map((c, k) => celda(c, r, k)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${ult}${h.filas.length}"/></worksheet>`;
  });
  return new Blob([zipSync(Object.fromEntries(Object.entries(archivos).map(([k, v]) => [k, strToU8(v)]))) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
