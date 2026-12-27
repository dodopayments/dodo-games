const money = (dollars: number) =>
  dollars.toLocaleString('en-US', { style: 'currency', currency: 'USD' }).replace('-', '\u2212');

function line(label: string, value: string, className = ''): HTMLElement {
  const row = document.createElement('div');
  row.className = `receipt__line ${className}`;
  const name = document.createElement('span');
  name.textContent = label;
  const amount = document.createElement('span');
  amount.textContent = value;
  row.append(name, amount);
  return row;
}

function text(content: string, className: string): HTMLElement {
  const element = document.createElement('p');
  element.className = className;
  element.textContent = content;
  return element;
}

/** Prints what the player owes for the coins they put in. Nothing, as it turns out. */
export function setUpReceipt(paper: HTMLElement): () => void {
  let coins = 0;
  const close = () => {
    paper.hidden = true;
    coins = 0;
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  return () => {
    coins++;
    const now = new Date();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'receipt__close';
    button.textContent = 'Tear off';
    button.addEventListener('click', close);
    const total = coins * 0.25;
    paper.replaceChildren(
      text('Dodo Games', 'receipt__title'),
      text(now.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), 'receipt__date'),
      line(`${coins} x Procrastination`, money(total)),
      line('Sales tax', 'Handled'),
      line('On the house', money(-total)),
      line('Total', money(0), 'receipt__line--total'),
      text('Dodo Payments is your merchant of record. No refunds on lost afternoons.', 'receipt__note'),
      button,
    );
    paper.hidden = false;
    paper.classList.remove('is-printing');
    // Reading the size restarts the animation for a second coin.
    void paper.offsetHeight;
    paper.classList.add('is-printing');
  };
}
