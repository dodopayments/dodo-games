import { Group, PlaneGeometry } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay } from '../../engine/materials.ts';
import { bake, part, roundedBox } from '../../engine/models/shapes.ts';
import { type Currency, RATES } from './sim.ts';

/** One colour per currency, on the board and on its banknotes. */
export const CASH: Record<Currency, { color: string; symbol: string }> = {
  USD: { color: '#7BD389', symbol: '$' },
  EUR: { color: '#7FB2FF', symbol: '€' },
  GBP: { color: '#C39BFF', symbol: '£' },
  INR: { color: '#FF9F5A', symbol: '₹' },
  SGD: { color: '#FF8088', symbol: 'S$' },
  JPY: { color: '#F1E7CF', symbol: '¥' },
  AED: { color: '#3ED6B5', symbol: 'Dh' },
  AUD: { color: '#FFD24A', symbol: 'A$' },
  CAD: { color: '#FF93CB', symbol: 'C$' },
  CHF: { color: '#AEBBD0', symbol: 'Fr' },
};

const NOTES = 6;
const NOTE = { w: 1.7, h: 0.07, d: 0.86 } as const;

/** A banded bundle of notes. */
function bundle(currency: Currency): Group {
  const { color, symbol } = CASH[currency];
  const g = new Group();
  for (let i = 0; i < NOTES; i++) {
    part(
      roundedBox(NOTE.w, NOTE.h, NOTE.d, 0.02, 1),
      clay(i % 2 ? '#F7F7F2' : color, { rough: 0.85 }),
      { at: [0, (i + 0.5) * NOTE.h, 0], turn: [0, (((i * 5) % 7) - 3) * 0.012, 0] },
      g,
    );
  }
  const top = NOTES * NOTE.h;
  const face = clay('#FFFFFF', {
    rough: 0.85,
    map: labelTexture(symbol, { background: color, width: 256, height: 128, size: 104, weight: 900 }),
  });
  part(
    new PlaneGeometry(NOTE.w - 0.08, NOTE.d - 0.08),
    face,
    { at: [0, top + 0.004, 0], turn: [-Math.PI / 2, 0, 0], shadow: false },
    g,
  );
  for (const x of [-0.6, 0.6]) {
    part(
      roundedBox(0.14, top + 0.03, NOTE.d + 0.03, 0.02, 1),
      clay('#F7F7F2'),
      { at: [x, top / 2 + 0.005, 0] },
      g,
    );
  }
  return bake(g);
}

/** One bundle of every currency in the same spot, with only the wanted one showing. */
export class Cash extends Group {
  private readonly bundles = new Map<Currency, Group>();

  constructor() {
    super();
    // Leans towards the camera, which looks along the counter and would otherwise only see the edges.
    this.rotation.x = 0.62;
    for (const currency of Object.keys(RATES) as Currency[]) {
      const model = bundle(currency);
      this.bundles.set(currency, model);
      this.add(model);
    }
  }

  show(currency: Currency): void {
    for (const [key, model] of this.bundles) model.visible = key === currency;
  }
}
