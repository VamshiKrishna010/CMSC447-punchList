import { daysOverdue } from '../lib/dates';
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from '../lib/types';
import type { ProjectSummary, PunchItem } from '../lib/types';

export type ReportKind = 'summary' | 'assignee_overdue';
type Cell = string | number;
type Section = { title: string; headers: string[]; rows: Cell[][] };

function overdueDays(item: PunchItem) {
  return item.due_date && !item.is_voided && item.status !== 'closed'
    ? daysOverdue(item.due_date)
    : 0;
}

function summary(items: PunchItem[]): Section[] {
  const active = items.filter((item) => !item.is_voided);
  const closed = active.filter((item) => item.status === 'closed').length;
  const categories = new Map<string, number>();
  for (const item of active) {
    const category = CATEGORY_LABEL[item.category];
    categories.set(category, (categories.get(category) ?? 0) + 1);
  }

  return [
    {
      title: 'Progress',
      headers: ['Metric', 'Value'],
      rows: [
        ...Object.entries(STATUS_LABEL).map(([status, label]) => [
          label,
          active.filter((item) => item.status === status).length,
        ]),
        ['Percent closed', active.length ? Math.round((1000 * closed) / active.length) / 10 : 0],
        ['Overdue', active.filter((item) => overdueDays(item) > 0).length],
        ['Voided', items.length - active.length],
      ],
    },
    {
      title: 'Categories',
      headers: ['Category', 'Count'],
      rows: [...categories].sort(([a], [b]) => a.localeCompare(b)),
    },
    {
      title: 'Punch items',
      headers: [
        'Number',
        'Title',
        'Drawing',
        'Location',
        'Category',
        'Priority',
        'Status',
        'Assignee',
        'Due date',
      ],
      rows: items.map((item) => [
        item.item_number,
        item.title,
        item.drawing?.name ?? 'Unpinned',
        item.location ?? '',
        CATEGORY_LABEL[item.category],
        PRIORITY_LABEL[item.priority],
        item.is_voided ? 'Voided' : STATUS_LABEL[item.status],
        item.assignee?.name ?? 'Unassigned',
        item.due_date ?? '',
      ]),
    },
  ];
}

function assignees(items: PunchItem[]): Section[] {
  const groups = new Map<
    string | null,
    { name: string; company: string; open: number; inProgress: number; overdue: number }
  >();
  const overdue: { days: number; item: PunchItem }[] = [];
  for (const item of items) {
    if (item.is_voided || item.status === 'closed') continue;
    const key = item.assignee_id;
    const group = groups.get(key) ?? {
      name: item.assignee?.name ?? 'Unassigned',
      company: item.assignee?.company ?? '',
      open: 0,
      inProgress: 0,
      overdue: 0,
    };
    if (item.status === 'open') group.open++;
    else if (item.status === 'in_progress') group.inProgress++;
    const days = overdueDays(item);
    if (days > 0) {
      group.overdue++;
      overdue.push({ days, item });
    }
    groups.set(key, group);
  }

  return [
    {
      title: 'Open work by assignee',
      headers: ['Assignee', 'Company', 'Open', 'In progress', 'Overdue'],
      rows: [...groups.values()]
        .sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name))
        .map((group) => [group.name, group.company, group.open, group.inProgress, group.overdue]),
    },
    {
      title: 'Overdue items',
      headers: ['Number', 'Title', 'Assignee', 'Company', 'Due date', 'Days overdue', 'Status'],
      rows: overdue
        .sort((a, b) => b.days - a.days || a.item.item_number - b.item.item_number)
        .map(({ days, item }) => [
          item.item_number,
          item.title,
          item.assignee?.name ?? 'Unassigned',
          item.assignee?.company ?? '',
          item.due_date ?? '',
          days,
          STATUS_LABEL[item.status],
        ]),
    },
  ];
}

function csvCell(value: Cell) {
  if (typeof value === 'number') return String(value);
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

async function pdfReport(title: string, project: string, date: string, sections: Section[]) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage();
  let y = page.getHeight() - 44;
  const width = page.getWidth() - 88;

  function line(text: string, size = 10, heading = false) {
    const face = heading ? bold : font;
    // Standard PDF fonts have a limited character set.
    const safe = Array.from(text.replace(/[\r\n\t]/g, ' '), (character) => {
      try {
        face.encodeText(character);
        return character;
      } catch {
        return '?';
      }
    }).join('');
    let chunk = '';
    const draw = () => {
      if (y < 44) {
        page = pdf.addPage();
        y = page.getHeight() - 44;
      }
      page.drawText(chunk, { x: 44, y, size, font: face });
      y -= size + 5;
    };
    for (const word of safe.split(/(?<= )/)) {
      if (chunk && face.widthOfTextAtSize(chunk + word, size) > width) {
        draw();
        chunk = '';
      }
      for (const character of word) {
        if (face.widthOfTextAtSize(chunk + character, size) > width) {
          draw();
          chunk = '';
        }
        chunk += character;
      }
    }
    draw();
  }

  line(title, 20, true);
  line(project, 13, true);
  line(date);
  for (const section of sections) {
    y -= 12;
    line(section.title, 14, true);
    if (!section.rows.length) line('None');
    for (const row of section.rows) {
      line(
        row
          .map((cell, index) => (cell === '' ? '' : `${section.headers[index]}: ${cell}`))
          .filter(Boolean)
          .join('  |  '),
      );
    }
  }
  return pdf.saveAsBase64({ dataUri: true });
}

export async function createDemoReport(
  project: ProjectSummary,
  items: PunchItem[],
  kind: ReportKind,
  format: 'pdf' | 'csv',
  createdAt: string,
) {
  const title = kind === 'summary' ? 'Punch List Summary' : 'Assignee / Overdue';
  const sorted = [...items].sort((a, b) => a.item_number - b.item_number);
  const sections = kind === 'summary' ? summary(sorted) : assignees(sorted);
  const date = new Date(createdAt).toLocaleString();
  if (format === 'pdf') return pdfReport(title, project.name, date, sections);
  const rows: Cell[][] = [
    [title],
    ['Project', project.name],
    ['Generated', date],
    ...sections.flatMap((section) => [[], [section.title], section.headers, ...section.rows]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  return `data:text/csv;charset=utf-8,${encodeURIComponent('\uFEFF' + csv)}`;
}
