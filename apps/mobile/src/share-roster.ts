import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import type { Holiday, ShiftType } from './api';
import type { CalendarDay } from './calendar';
import { abbrOf, textColorOn } from './shift-types';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface RosterPrint {
  group: string;
  title: string;
  days: CalendarDay[];
  rows: { id: string; name: string }[];
  cell: (rowId: string, day: string) => ShiftType[];
  holidays: Holiday[];
}

/**
 * El cuadrante como página para imprimir o compartir (U5): una tabla con una
 * fila por persona y una columna por día, con los colores de cada turno, la
 * leyenda y los festivos. En horizontal, para que quepa un mes.
 */
export function rosterHtml({ group, title, days, rows, cell, holidays }: RosterPrint): string {
  const holidayDays = new Set(holidays.map((h) => h.day));
  const used = new Map<string, ShiftType>();
  const dayClass = (d: CalendarDay) => (holidayDays.has(d.key) ? 'holiday' : d.weekday >= 5 ? 'weekend' : '');
  const head = days.map((d) => `<th class="${dayClass(d)}">${WEEKDAYS[d.weekday]}<br>${d.number}</th>`).join('');
  const body = rows.map((r) => {
    const cells = days.map((d) => {
      const types = cell(r.id, d.key);
      types.forEach((t) => used.set(t.id, t));
      if (types.length === 0) return `<td class="${dayClass(d)}"></td>`;
      const t = types[0]!;
      return `<td style="background:${t.color};color:${textColorOn(t.color)}">${types.map((x) => escape(abbrOf(x))).join('<br>')}</td>`;
    }).join('');
    return `<tr><th class="name">${escape(r.name)}</th>${cells}</tr>`;
  }).join('');
  const legend = [...used.values()].map((t) =>
    `<span class="chip" style="background:${t.color};color:${textColorOn(t.color)}">${escape(abbrOf(t))}</span> ${escape(t.name)}`).join('&nbsp;&nbsp; ');
  const holidayList = holidays.map((h) => `${h.day.slice(8, 10)}/${h.day.slice(5, 7)} ${escape(h.name)}`).join(' · ');
  const small = days.length > 20;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${escape(group)} · ${escape(title)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #0a1a4f; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 2px; } h2 { font-size: 13px; font-weight: 400; color: #5b6b8c; margin: 0 0 10px; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  th, td { border: 1px solid #c9d3e6; text-align: center; font-size: ${small ? 8 : 11}px; padding: ${small ? 2 : 4}px 0; overflow: hidden; }
  th { background: #f3f6fc; font-weight: 600; }
  th.name { text-align: left; padding-left: 4px; width: ${small ? 90 : 120}px; background: #fff; font-size: ${small ? 9 : 11}px; white-space: nowrap; text-overflow: ellipsis; }
  td { font-weight: 700; height: ${small ? 18 : 26}px; }
  .weekend { background: #eef1f6; } .holiday { background: #fde8e8; color: #c62828; }
  .legend { margin-top: 10px; font-size: 11px; line-height: 2; } .chip { padding: 2px 5px; border-radius: 4px; font-weight: 700; }
  .holidays { margin-top: 4px; font-size: 10px; color: #c62828; } .foot { margin-top: 8px; font-size: 9px; color: #8a96ad; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>
<h1>${escape(group)}</h1><h2>Cuadrante · ${escape(title)}</h2>
<table><thead><tr><th class="name"></th>${head}</tr></thead><tbody>${body}</tbody></table>
${legend ? `<div class="legend">${legend}</div>` : ''}
${holidayList ? `<div class="holidays">Festivos: ${holidayList}</div>` : ''}
<div class="foot">Los días vacíos son libres. Hecho con Turnia.</div>
</body></html>`;
}

/**
 * Comparte el cuadrante: en el móvil, un PDF para WhatsApp, el correo,
 * imprimir o guardar; en el navegador, la ventana de imprimir (y guardar como PDF).
 */
export async function shareRoster(print: RosterPrint): Promise<void> {
  const html = rosterHtml(print);
  if (Platform.OS === 'web') {
    printOnWeb(html);
    return;
  }
  // A4 en horizontal, en puntos.
  const { uri } = await Print.printToFileAsync({ html, width: 842, height: 595 });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Cuadrante · ${print.title}` });
}

/** En el navegador: la página del cuadrante en un marco oculto, y la ventana de imprimir (desde ahí, «Guardar como PDF»). */
function printOnWeb(html: string) {
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  document.body.appendChild(frame);
  const doc = frame.contentWindow!.document;
  doc.open();
  doc.write(html);
  doc.close();
  // Se quita el marco un rato después de imprimir.
  setTimeout(() => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 60_000);
  }, 250);
}
