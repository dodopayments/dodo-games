import { trackBossMode } from '../engine/analytics.ts';

const FILE = 'Q3_Budget_Projections_Final_v2.xlsx - Excel';
const RIBBON = ['File', 'Home', 'Insert', 'Page Layout', 'Formulas', 'Data', 'Review'];
const ROWS = [
  ['EXPENSE REPORT, Q3', '', '', '', '', ''],
  ['Category', 'Jan', 'Feb', 'Mar', 'Q1 Total', 'Trend'],
  ['Server Costs', '$12,040', '$13,500', '$11,200', '$36,740', '-2.4%'],
  ['API Usage', '$4,000', '$4,200', '$5,100', '$13,300', '+12%'],
  ['Payroll', '$88,000', '$88,000', '$92,400', '$268,400', '+5%'],
  ['Coffee', '$800', '$950', '$1,200', '$2,950', 'CRITICAL'],
  ['Marketing', '$22,300', '$18,900', '$27,600', '$68,800', '+8%'],
  ['Compliance', '$9,500', '$9,500', '$14,200', '$33,200', '-1.1%'],
  ...Array.from({ length: 22 }, () => ['', '', '', '', '', '']),
];

function box(className: string, ...children: (Node | string)[]): HTMLDivElement {
  const element = document.createElement('div');
  element.className = className;
  element.append(...children);
  return element;
}

function sheet(): HTMLTableElement {
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const name of ['', 'A', 'B', 'C', 'D', 'E', 'F']) {
    const cell = document.createElement('th');
    cell.textContent = name;
    head.append(cell);
  }
  const body = table.createTBody();
  ROWS.forEach((row, i) => {
    const line = body.insertRow();
    const number = document.createElement('th');
    number.textContent = String(i + 1);
    line.append(number);
    for (const text of row) line.insertCell().textContent = text;
  });
  return table;
}

/** Covers the page with a convincing spreadsheet. Double-click or Escape brings the games back. */
export function setUpBossMode(button: HTMLElement, screen: HTMLElement): void {
  const title = document.title;
  const toggle = (open: boolean) => {
    if (open && !screen.hasChildNodes()) {
      screen.append(
        box('boss__title', FILE),
        box('boss__ribbon', ...RIBBON.map((name) => box('', name))),
        box('boss__sheet', sheet()),
        box('boss__hint', 'Double-click anywhere, or press Escape, to return to the fun.'),
      );
    }
    screen.hidden = !open;
    for (const part of document.querySelectorAll<HTMLElement>('.top, main, .foot')) part.inert = open;
    document.title = open ? FILE : title;
    document.body.style.overflow = open ? 'hidden' : '';
    (open ? screen : button).focus();
    trackBossMode(open);
  };
  button.addEventListener('click', () => toggle(true));
  screen.addEventListener('dblclick', () => toggle(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !screen.hidden) toggle(false);
  });
}
