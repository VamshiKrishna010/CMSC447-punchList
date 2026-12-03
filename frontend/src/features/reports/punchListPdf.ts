import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFImage } from 'pdf-lib';
import { toISODate } from '../../lib/dates';
import { PRIORITY_LABEL, STATUS_LABEL } from '../../lib/types';
import type { ProjectSummary } from '../../lib/types';
import { reportBuilding } from './punchListReportData';
import type { ReportItem } from './punchListReportData';

const [width, height] = PageSizes.Letter;
const margin = 42;
const contentWidth = width - margin * 2;
const bottom = 53;
const ink = rgb(0.11, 0.12, 0.14);
const muted = rgb(0.32, 0.35, 0.39);
const rule = rgb(0.86, 0.87, 0.89);
const wash = rgb(0.96, 0.97, 0.98);
const gold = rgb(1, 0.77, 0.16);
const white = rgb(1, 1, 1);
const red = rgb(0.67, 0.15, 0.17);
const orange = rgb(0.61, 0.29, 0.07);
const green = rgb(0.17, 0.39, 0.27);
const blue = rgb(0.12, 0.31, 0.55);
const darkRed = rgb(0.44, 0.06, 0.11);
type Color = ReturnType<typeof rgb>;
type Block = { height: number; draw: () => void };

function wrap(text: string, font: PDFFont, size: number, maxWidth: number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const token of paragraph.split(/\s+/)) {
      const word = Array.from(token, (character) => {
        try {
          font.encodeText(character);
          return character;
        } catch {
          return '?';
        }
      }).join('');
      const next = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const character of word) {
        if (font.widthOfTextAtSize(line + character, size) > maxWidth) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function punchListFilename(project: string, date: Date) {
  const name = Array.from(project, (character) => (character.charCodeAt(0) < 32 ? '_' : character))
    .join('')
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 120);
  return `Punch_List_${name || 'Project'}_${toISODate(date)}.pdf`;
}

async function embedPhoto(pdf: PDFDocument, url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Photo unavailable.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (bytes.length <= 1_000_000 || typeof createImageBitmap === 'undefined') {
    if (jpeg) return pdf.embedJpg(bytes);
    if (png) return pdf.embedPng(bytes);
  }
  // Downsample large site photos and decode other formats when the browser supports them.
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: response.headers.get('content-type') ?? '' }),
  );
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo decoder unavailable.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return pdf.embedJpg(canvas.toDataURL('image/jpeg', 0.85));
  } finally {
    bitmap.close();
  }
}

export async function createPunchListPdf({
  project,
  building,
  generatedBy,
  date,
  entries,
  loadItem,
  logo,
  signal,
}: {
  project: ProjectSummary;
  building: string;
  generatedBy: string;
  date: Date;
  entries: ReportItem['item'][];
  loadItem: (item: ReportItem['item']) => Promise<ReportItem>;
  logo?: ArrayBuffer;
  signal?: AbortSignal;
}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Punch List Report');
  pdf.setAuthor(generatedBy);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage(PageSizes.Letter);
  let y = height - margin;
  let missingPhotos = 0;

  function text(value: string, x: number, top: number, size: number, font = regular, color = ink) {
    page.drawText(value, { x, y: top - size, size, font, color });
  }

  function divider() {
    page.drawLine({
      start: { x: margin, y },
      end: { x: width - margin, y },
      color: rule,
      thickness: 0.6,
    });
  }

  function nextPage() {
    page = pdf.addPage(PageSizes.Letter);
    y = height - margin;
    text('Punch List Report', margin, y, 12, bold);
    const projectLine = wrap(project.name, regular, 9, contentWidth - 155)[0];
    text(projectLine, margin + 155, y, 9, regular, muted);
    y -= 22;
    divider();
    y -= 14;
  }

  function keep(space: number) {
    if (y - space < bottom) nextPage();
  }

  function paragraph(value: string, size = 10, font = regular, color = ink) {
    for (const line of wrap(value, font, size, contentWidth)) {
      keep(size + 4);
      text(line, margin, y, size, font, color);
      y -= size + 4;
    }
  }

  function fields(values: [string, string | null | undefined][]) {
    const col = (contentWidth - 20) / 2;
    const pairs = values.filter(([, value]) => value);
    for (let index = 0; index < pairs.length; index += 2) {
      const cells = pairs.slice(index, index + 2).map(([label, value]) => ({
        label,
        lines: wrap(value!, regular, 10, col),
      }));
      const space = 14 + Math.max(...cells.map((cell) => cell.lines.length)) * 13;
      keep(space);
      cells.forEach(({ label, lines }, column) => {
        const x = margin + column * (col + 20);
        text(label, x, y, 8, bold, muted);
        lines.forEach((line, row) => text(line, x, y - 11 - row * 13, 10));
      });
      y -= space;
    }
  }

  function badge(label: string, x: number, color: Color) {
    const badgeWidth = bold.widthOfTextAtSize(label, 8) + 14;
    page.drawRectangle({ x, y: y - 17, width: badgeWidth, height: 17, color });
    text(label, x + 7, y - 3, 8, bold, white);
    return badgeWidth + 7;
  }

  if (logo) {
    const image = await pdf.embedPng(logo);
    const size = image.scaleToFit(155, 36);
    page.drawImage(image, { x: margin, y: y - size.height, ...size });
    y -= size.height + 7;
  }
  paragraph('University of Maryland, Baltimore County', 10, bold);
  y -= 12;
  paragraph('Punch List Report', 29, bold);
  page.drawRectangle({ x: margin, y: y - 5, width: 55, height: 3, color: gold });
  y -= 17;
  fields([
    ['Project', project.name],
    ['Building / location', building || project.location],
    ['Generated', toISODate(date)],
    ['Generated by', generatedBy],
    ['Total punch list items', String(entries.length)],
  ]);
  y -= 10;

  const open = entries.filter((item) => item.status === 'open').length;
  const inProgress = entries.filter((item) => item.status === 'in_progress').length;
  const review = entries.filter((item) => item.status === 'ready_for_review').length;
  const closed = entries.filter((item) => item.status === 'closed').length;
  const overdue = entries.filter((item) => item.is_overdue).length;
  const percent = entries.length ? Math.round((closed * 100) / entries.length) : 0;
  keep(128);
  paragraph('Executive summary', 17, bold);
  const metrics = [
    ['Total', entries.length],
    ['Open', open],
    ['In progress', inProgress],
    ['Ready for review', review],
    ['Closed', closed],
    ['Overdue', overdue],
  ];
  const tileWidth = (contentWidth - 6 * (metrics.length - 1)) / metrics.length;
  metrics.forEach(([label, count], index) => {
    const x = margin + index * (tileWidth + 6);
    page.drawRectangle({ x, y: y - 47, width: tileWidth, height: 47, color: wash });
    text(String(count), x + 9, y - 5, 19, bold);
    text(String(label), x + 9, y - 28, 9, regular, muted);
  });
  y -= 54;
  paragraph(`${percent}% complete`, 10, bold);
  page.drawRectangle({ x: margin, y: y - 8, width: contentWidth, height: 8, color: rule });
  if (percent)
    page.drawRectangle({
      x: margin,
      y: y - 8,
      width: (contentWidth * percent) / 100,
      height: 8,
      color: gold,
    });
  y -= 25;
  if (!entries.length) paragraph('No punch items match the report filters.', 10, regular, muted);

  for (const [itemIndex, entry] of entries.entries()) {
    if (itemIndex > 0 && itemIndex % 25 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    signal?.throwIfAborted();
    const { item, photos, comments } = await loadItem(entry);
    const title = wrap(`#${item.item_number}  ${item.title}`, bold, 16, contentWidth);
    const info: [string, string | null | undefined][] = [
      ['Item ID', item.id],
      ['Building', reportBuilding(project, item)],
      ['Floor / room / location', item.location],
      [
        'Assigned to',
        item.assignee ? `${item.assignee.name} / ${item.assignee.company}` : 'Unassigned',
      ],
      ['Created by', item.created_by.name],
      ['Created', toISODate(new Date(item.created_at))],
      ['Due', item.due_date],
      ['Closed', item.completed_at ? toISODate(new Date(item.completed_at)) : null],
    ];
    const blocks: Block[] = [];
    const addText = (label: string, value: string) => {
      const lines = wrap(value, regular, 10, contentWidth);
      blocks.push({
        height: 21 + lines.length * 14,
        draw: () => {
          keep(26);
          paragraph(label, 10, bold);
          paragraph(value);
          y -= 7;
        },
      });
    };
    if (item.description) addText('Description', item.description);
    const photoWidth = (contentWidth - 14) / 2;
    const pictures: { image: PDFImage; caption: string }[] = [];
    for (const photo of photos) {
      try {
        pictures.push({
          image: await embedPhoto(pdf, photo.url, signal),
          caption: photo.original_name ?? '',
        });
      } catch {
        signal?.throwIfAborted();
        missingPhotos++;
      }
    }
    const before = pictures.find((photo) => /\bbefore\b/i.test(photo.caption));
    const after = pictures.find((photo) => /\bafter\b/i.test(photo.caption));
    if (before && after && before !== after) {
      const rest = pictures.filter((photo) => photo !== before && photo !== after);
      pictures.splice(0, pictures.length, before, after, ...rest);
    }
    for (let index = 0; index < pictures.length; index += 2) {
      const row = pictures.slice(index, index + 2).map(({ image, caption }) => ({
        image,
        size: image.scaleToFit(photoWidth, 172),
        caption: caption ? wrap(caption, regular, 9, photoWidth) : [],
      }));
      const rowHeight =
        Math.max(...row.map(({ size, caption }) => size.height + caption.length * 12)) + 12;
      const heading = index === 0 ? 17 : 0;
      blocks.push({
        height: rowHeight + heading,
        draw: () => {
          keep(rowHeight + heading);
          if (heading) paragraph('Photo documentation', 10, bold);
          row.forEach(({ image, size, caption }, column) => {
            const x = margin + column * (photoWidth + 14);
            page.drawImage(image, { x, y: y - size.height, ...size });
            caption.forEach((line, number) =>
              text(line, x, y - size.height - 3 - number * 12, 9, regular, muted),
            );
          });
          y -= rowHeight;
        },
      });
    }

    comments.forEach((comment) => {
      const resolution = /^Completion note:\s*/i.test(comment.body);
      addText(
        `${resolution ? 'Resolution note' : 'Comment'} / ${comment.author.name} / ${toISODate(new Date(comment.created_at))}`,
        resolution ? comment.body.replace(/^Completion note:\s*/i, '') : comment.body,
      );
    });

    const pairs = info.filter(([, value]) => value);
    let infoHeight = 0;
    const col = (contentWidth - 20) / 2;
    for (let index = 0; index < pairs.length; index += 2) {
      infoHeight +=
        14 +
        Math.max(
          ...pairs
            .slice(index, index + 2)
            .map(([, value]) => wrap(value!, regular, 10, col).length),
        ) *
          13;
    }
    const headerHeight = title.length * 20 + 40;
    const totalHeight =
      headerHeight + infoHeight + blocks.reduce((total, block) => total + block.height, 0);
    keep(
      totalHeight <= height - margin - bottom - 36
        ? totalHeight
        : headerHeight + Math.min(infoHeight, 54),
    );
    divider();
    y -= 10;
    paragraph(`#${item.item_number}  ${item.title}`, 16, bold);
    const colors = { open: red, in_progress: orange, ready_for_review: blue, closed: green };
    const priorities = { critical: darkRed, high: red, medium: orange, low: muted };
    let x = margin + badge(STATUS_LABEL[item.status], margin, colors[item.status]);
    if (item.is_overdue) x += badge('Overdue', x, darkRed);
    badge(`${PRIORITY_LABEL[item.priority]} priority`, x, priorities[item.priority]);
    y -= 23;
    fields(info);
    blocks.forEach((block) => block.draw());
    y -= 7;
  }

  const pages = pdf.getPages();
  pages.forEach((footerPage, index) => {
    const indexLabel = `Page ${index + 1} of ${pages.length}`;
    const name = wrap(project.name, regular, 8, contentWidth - 100)[0];
    footerPage.drawLine({
      start: { x: margin, y: 42 },
      end: { x: width - margin, y: 42 },
      color: rule,
      thickness: 0.6,
    });
    footerPage.drawText(name, { x: margin, y: 28, size: 8, font: regular, color: muted });
    footerPage.drawText(indexLabel, {
      x: width - margin - regular.widthOfTextAtSize(indexLabel, 8),
      y: 28,
      size: 8,
      font: regular,
      color: muted,
    });
  });
  return { bytes: await pdf.save(), missingPhotos };
}
