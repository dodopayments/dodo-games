import { CanvasTexture, Group, PlaneGeometry, SRGBColorSpace } from 'three/webgpu';
import { FONT } from '../../engine/labels.ts';
import { clay, INK, LIME } from '../../engine/materials.ts';
import { bake, cone, cylinder, group, part, roundedBox, torus } from '../../engine/models/shapes.ts';
import { RULES } from './sim.ts';

const PAGE = { wide: 2.7, deep: 3.5, pixels: 200 };
const PENCIL_INK = '#2B2C34';

type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

/** A lined page lying on the notebook. Returns a function that draws it anew. */
function createPage(side: -1 | 1, parent: Group): (draw: Draw) => void {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE.wide * PAGE.pixels;
  canvas.height = PAGE.deep * PAGE.pixels;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  part(
    new PlaneGeometry(PAGE.wide - 0.08, PAGE.deep - 0.08),
    clay('#FFFFFF', { rough: 0.9, map: texture }),
    { at: [side * (PAGE.wide / 2 + 0.05), 0.213, 0], turn: [-Math.PI / 2, 0, 0], shadow: false },
    parent,
  ).receiveShadow = true;
  return (draw) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;
    ctx.fillStyle = '#FFFDF4';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#D3E3EE';
    for (let y = 110; y < height; y += 50) ctx.fillRect(0, y, width, 2);
    ctx.fillStyle = PENCIL_INK;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    draw(ctx, width, height);
    texture.needsUpdate = true;
  };
}

const HINTS: { fill: string; text: string[]; ink: string }[] = [
  { fill: LIME, ink: INK, text: ['Right letter,', 'right place'] },
  { fill: '#FFAE1A', ink: INK, text: ['In the word,', 'wrong place'] },
  { fill: '#5E6470', ink: '#EFEDE6', text: ['Not in', 'the word'] },
];

const drawHints: Draw = (ctx) => {
  ctx.font = `800 54px ${FONT}`;
  ctx.fillText('Block colours', 44, 72);
  HINTS.forEach(({ fill, ink, text }, i) => {
    const y = 214 + i * 178;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(44, y - 64, 128, 128, 18);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = `800 84px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('API'[i] ?? '', 108, y + 6);
    ctx.textAlign = 'left';
    ctx.fillStyle = PENCIL_INK;
    ctx.font = `700 46px ${FONT}`;
    text.forEach((line, n) => {
      ctx.fillText(line, 204, y - 27 + n * 54);
    });
  });
};

const drawWins =
  (wins: readonly number[], latest: number): Draw =>
  (ctx, width) => {
    ctx.font = `800 54px ${FONT}`;
    ctx.fillText('Guesses to win', 44, 72);
    const most = Math.max(1, ...wins);
    ctx.font = `800 48px ${FONT}`;
    for (let i = 0; i < RULES.guesses; i++) {
      const count = wins[i] ?? 0;
      const y = 178 + i * 86;
      const bar = 16 + (count / most) * (width - 240);
      ctx.fillStyle = PENCIL_INK;
      ctx.fillText(String(i + 1), 44, y);
      ctx.fillStyle = i === latest ? '#A6DB00' : '#5F8FA6';
      ctx.beginPath();
      ctx.roundRect(92, y - 30, bar, 58, 12);
      ctx.fill();
      ctx.fillStyle = PENCIL_INK;
      ctx.fillText(String(count), 108 + bar, y);
    }
  };

/** The open notebook: what the colours mean on the left, wins by number of guesses on the right. */
export function createNotebook() {
  const book = new Group();
  const still = group();
  const cover = roundedBox(PAGE.wide * 2 + 0.3, 0.1, PAGE.deep + 0.2, 0.04);
  part(cover, clay('#E9674A', { rough: 0.6 }), { at: [0, 0.05, 0] }, still);
  const paper = clay('#FFFDF4', { rough: 0.9 });
  for (const side of [-1, 1]) {
    const sheets = roundedBox(PAGE.wide, 0.12, PAGE.deep, 0.03);
    part(sheets, paper, { at: [side * (PAGE.wide / 2 + 0.05), 0.15, 0] }, still);
  }
  const wire = clay('#C9CDD6', { rough: 0.3, metal: 0.8 });
  for (let i = 0; i < 9; i++) part(torus(0.12, 0.022), wire, { at: [0, 0.2, (i - 4) * 0.38] }, still);

  const pencil = group([0.4, 0.08, 2.25], still);
  pencil.rotation.y = 1.42;
  const flat: [number, number, number] = [Math.PI / 2, 0, 0];
  part(cylinder(0.075, 0.075, 1.9, 6), clay('#FFC531', { rough: 0.45 }), { turn: flat }, pencil);
  part(cylinder(0.08, 0.08, 0.12, 14), wire, { at: [0, 0, 0.98], turn: flat }, pencil);
  part(cylinder(0.075, 0.075, 0.16, 14), clay('#FF8D8D'), { at: [0, 0, 1.12], turn: flat }, pencil);
  part(cone(0.075, 0.24, 14), clay('#F0D9AE'), { at: [0, 0, -1.07], turn: [-Math.PI / 2, 0, 0] }, pencil);
  part(cone(0.027, 0.09, 10), clay(INK), { at: [0, 0, -1.15], turn: [-Math.PI / 2, 0, 0] }, pencil);
  book.add(bake(still));

  createPage(-1, book)(drawHints);
  const winsPage = createPage(1, book);
  let drawn = '';
  return {
    book,
    /** Redraws the wins. `latest` marks the round just won, counted from 0. */
    chart(wins: readonly number[], latest: number): void {
      const key = `${wins} ${latest}`;
      if (key === drawn) return;
      drawn = key;
      winsPage(drawWins(wins, latest));
    },
  };
}
