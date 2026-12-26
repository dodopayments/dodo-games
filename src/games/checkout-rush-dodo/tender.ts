import {
  CircleGeometry,
  Group,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  type Texture,
  Vector2,
} from 'three/webgpu';
import { drawnTexture, ICONS, type IconName } from '../../engine/labels.ts';
import { clay, INK } from '../../engine/materials.ts';
import { bake, capsule, cylinder, extruded, part, roundedBox } from '../../engine/models/shapes.ts';
import { PAYMENTS, type Payment } from './sim.ts';

/** One look per payment type. The button and the thing the customer holds up are both made from it. */
export const TENDER: Record<Payment, { label: string; icon: IconName; color: string; keys: string[] }> = {
  card: { label: 'Card', icon: 'card', color: '#4DA3FF', keys: ['KeyA', 'Digit1', 'Numpad1'] },
  crypto: { label: 'Crypto', icon: 'crypto', color: '#FF9F1C', keys: ['KeyS', 'Digit2', 'Numpad2'] },
  qr: { label: 'QR Pay', icon: 'qr', color: '#B57BFF', keys: ['KeyD', 'Digit3', 'Numpad3'] },
  upi: { label: 'UPI', icon: 'upi', color: '#21D0C3', keys: ['KeyF', 'Digit4', 'Numpad4'] },
};

/**
 * Unlit, so the colour on the sign is the colour on the button wherever the customer stands and whatever the
 * light does.
 */
function print(options: { color?: string; map?: Texture }): MeshBasicNodeMaterial {
  return new MeshBasicNodeMaterial({ ...options, fog: false });
}

/** The button's icon in heavy ink on the button's colour. `size` is the icon's width in texture pixels. */
function iconPrint(type: Payment, width: number, height: number, size: number) {
  const { color, icon } = TENDER[type];
  const map = drawnTexture(`tender-${type}`, width, height, (ctx) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    ctx.translate(width / 2, height / 2);
    ctx.scale(size / 24, size / 24);
    ctx.translate(-12, -12);
    ctx.strokeStyle = INK;
    ctx.lineWidth = STROKE;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(ICONS[icon]));
  });
  return print({ map });
}

/** Line width on the icon's own 24 unit grid, a touch heavier than on the button. */
const STROKE = 2.6;
const flat = { shadow: false } as const;
const rim = () => clay('#FFFFFF', { rough: 0.4 });

const BUILD: Record<Payment, (g: Group) => void> = {
  /** A wide bank card. */
  card(g) {
    part(roundedBox(1.5, 1, 0.09, 0.04), rim(), {}, g);
    const face = new PlaneGeometry(1.38, 0.88);
    part(face, iconPrint('card', 512, 326, 400), { at: [0, 0, 0.05], ...flat }, g);
  },
  /** A fat round token. */
  crypto(g) {
    part(cylinder(0.66, 0.66, 0.14, 48), rim(), { turn: [Math.PI / 2, 0, 0] }, g);
    part(
      new CircleGeometry(0.585, 48),
      iconPrint('crypto', 384, 384, 316),
      { at: [0, 0, 0.075], ...flat },
      g,
    );
  },
  /** A phone held upright, showing its code. */
  qr(g) {
    part(roundedBox(0.98, 1.36, 0.1, 0.045), rim(), {}, g);
    const face = new PlaneGeometry(0.86, 1.22);
    part(face, iconPrint('qr', 320, 454, 310), { at: [0, -0.01, 0.055], ...flat }, g);
    part(roundedBox(0.3, 0.05, 0.02, 0.008, 1), print({ color: INK }), { at: [0, 0.53, 0.06], ...flat }, g);
  },
  /** A sign shaped like the arrow in the mark. The icon is drawn in solid strokes. */
  upi(g) {
    const arrow = (grow: number): [number, number][] => [
      [-0.62 - grow, -0.66 - grow * 1.7],
      [0.78 + grow * 2, 0],
      [-0.62 - grow, 0.66 + grow * 1.7],
    ];
    part(extruded('upi-rim', arrow(0.04), 0.06, 0.03), rim(), {}, g);
    const face = print({ color: TENDER.upi.color });
    part(extruded('upi-face', arrow(-0.02), 0.01, 0), face, { at: [0, 0, 0.066], ...flat }, g);
    const unit = 0.045;
    const on = (x: number, y: number) => new Vector2((x - 13.7) * unit - 0.17, (12 - y) * unit);
    const ink = print({ color: INK });
    const [barTop, barFoot] = [on(13, 3), on(8, 21)];
    const [top, foot, tip] = [on(17.5, 6), on(14.5, 18), on(19.5, 12)];
    for (const [from, to] of [
      [barTop, barFoot],
      [top, foot],
      [foot, tip],
      [tip, top],
    ] as const) {
      const along = to.clone().sub(from);
      const middle = from.clone().add(to).multiplyScalar(0.5);
      part(
        capsule((STROKE * unit) / 2, along.length()),
        ink,
        {
          at: [middle.x, middle.y, 0.07],
          turn: [0, 0, along.angle() - Math.PI / 2],
          scale: [1, 1, 0.2],
          ...flat,
        },
        g,
      );
    }
  },
};

/** Half the height of each sign, for whoever has to hold it up. */
export const TENDER_REACH: Record<Payment, number> = { card: 0.5, crypto: 0.66, qr: 0.68, upi: 0.74 };

const made = new Map<Payment, Group>();

/** The payment as a solid thing, about 1.4 units across, facing +z. */
function tender(type: Payment): Group {
  let model = made.get(type);
  if (!model) {
    const parts = new Group();
    BUILD[type](parts);
    model = bake(parts);
    made.set(type, model);
  }
  return model.clone();
}

/** All four in one place, with only the wanted one showing, for people whose payment changes between visits. */
export function tenderSet(): { root: Group; show: (type: Payment) => void } {
  const root = new Group();
  const all = PAYMENTS.map((type) => {
    const model = tender(type);
    root.add(model);
    return { type, model };
  });
  return {
    root,
    show(type) {
      for (const entry of all) entry.model.visible = entry.type === type;
    },
  };
}
