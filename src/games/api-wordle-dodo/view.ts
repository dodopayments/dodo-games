import { Box3, Vector3 } from 'three/webgpu';
import { clay } from '../../engine/materials.ts';
import { lerp } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { cylinder, group, part } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { Blocks, cellX, cellZ } from './blocks.ts';
import { createDesk } from './desk.ts';
import { type Mark, RULES, type State } from './sim.ts';
import { createTray } from './tray.ts';

const FACING_PLAYER = -Math.PI / 2;
/** A phone held sideways, where style.css puts the keyboard and the stats beside the board. */
const SIDEWAYS = matchMedia('(max-height: 560px) and (orientation: landscape)');
/** Room for the back button left of the board there, in CSS pixels. */
const BACK_ROOM = 48;

export function createView(ctx: GameContext) {
  const { stage, shell } = ctx;
  const { scene } = stage;

  const desk = createDesk();
  const tray = createTray();
  const blocks = new Blocks();
  tray.root.add(blocks);
  desk.books.position.set(0, tray.rear.y - 0.4 - desk.bookTop, tray.rear.z + 0.3);
  scene.add(desk.root, tray.root);

  // A desk figure: the dodo on a turned wooden foot.
  const figure = group([0, 0, 0], scene);
  part(cylinder(0.62, 0.7, 0.16, 36), clay('#7A4426', { rough: 0.45 }), { at: [0.06, 0.08, 0] }, figure);
  const dodo = new Dodo();
  dodo.position.y = 0.16;
  dodo.pace = 1.2;
  figure.add(dodo);

  const mood = { pose: 'idle' as Dodo['pose'], left: 0 };
  const act = (pose: Dodo['pose'], seconds: number) => {
    mood.pose = pose;
    mood.left = seconds;
  };
  /** Seconds left of shaking its head at a word. */
  let refusing = 0;

  const box = new Box3();
  const framed = { x: 0, y: 0 };

  function layout(): void {
    const { viewport, insets, slide } = stage;
    const wide = viewport.width > viewport.height;
    framed.x = slide.x;
    framed.y = slide.y;
    desk.arrange(wide);
    if (wide) {
      figure.position.set(4.7, 0, 2.6);
      figure.rotation.y = FACING_PLAYER - 0.5;
      figure.scale.setScalar(1.3);
      // Leaning back, so that it looks up at the player.
      dodo.rotation.z = 0.32;
    } else {
      figure.position.set(1.95, tray.rear.y - 0.4, tray.rear.z - 0.55);
      figure.rotation.y = FACING_PLAYER - 0.25;
      figure.scale.setScalar(0.82);
      dodo.rotation.z = 0.12;
    }

    box.copy(tray.outline).applyMatrix4(tray.toWorld);
    // The upright box around a leaning tray looks wider than the tray, which would cost width on phones.
    box.min.x *= 0.9;
    box.max.x *= 0.9;
    const direction = new Vector3(0, 1, wide ? 0.66 : 0.5);
    // A panel is open: use the part of the screen it leaves free, where the picture is after it has slid over.
    if (slide.x > 0) {
      box.max.x = 5.5;
      const panel = Math.min(shell.menuSize().width, viewport.width * 0.55);
      stage.fit(box, direction, {
        left: panel - slide.x - insets.left,
        right: slide.x,
        bottom: 28 - insets.bottom,
      });
    } else if (slide.y < 0) {
      // A panel that leaves too little may cover the empty lower rows.
      const panel = Math.min(shell.menuSize().height - 44, viewport.height * 0.6);
      stage.fit(box, direction, { top: -slide.y, bottom: panel + slide.y - insets.bottom });
    } else if (SIDEWAYS.matches) {
      const right = shell.controls.clientWidth - insets.right;
      stage.fit(box, direction, { top: 12 - insets.top, left: BACK_ROOM, right });
    } else {
      stage.fit(box, direction);
    }
    stage.shadowArea(new Vector3(0, 0, -0.5), wide ? 9 : 6.5);
  }

  const spot = new Vector3();

  return {
    layout,

    /** Sets out the blocks of a round: none for a new one, all of them for one that is already played. */
    deal(state: State): void {
      blocks.clearAll();
      state.guesses.forEach((guess, row) => {
        [...guess].forEach((letter, col) => {
          blocks.drop(row, col, letter, state.marks[row]?.[col] ?? null, 0.25 + row * 0.09 + col * 0.03);
        });
      });
      [...state.typed].forEach((letter, col) => {
        blocks.drop(state.guesses.length, col, letter, null, 0.25 + col * 0.06);
      });
      mood.left = 0;
    },
    typed(row: number, col: number, letter: string): void {
      blocks.drop(row, col, letter);
      dodo.bounce(0.22);
    },
    erased(row: number, col: number): void {
      blocks.lift(row, col);
    },
    refused(row: number): void {
      blocks.shove(row);
      refusing = 0.6;
    },
    submitted(row: number, guess: string, marks: Mark[]): void {
      marks.forEach((mark, col) => {
        blocks.paint(row, col, guess[col] ?? '', mark);
      });
    },
    found(): void {
      dodo.bounce(-0.4);
    },
    won(row: number): void {
      for (let col = 0; col < RULES.letters; col++) blocks.hop(row, col, 9 + col * 1.1);
      act('cheer', 6);
    },
    lost(): void {
      act('duck', 6);
    },
    label: tray.label,
    chart: desk.chart,

    /** World position just above a block. */
    above: (row: number, col: number) =>
      tray.root.localToWorld(spot.set(cellX(col), 0.5, cellZ(row))).clone(),

    render(prev: State, curr: State, alpha: number, dt: number): void {
      if (framed.x !== stage.slide.x || framed.y !== stage.slide.y) layout();
      const sameRow = prev.guesses.length === curr.guesses.length;
      const turn = sameRow ? lerp(prev.turn, curr.turn, alpha) : curr.turn;
      blocks.update(dt, curr.guesses.length - 1, turn);
      desk.update(dt);
      mood.left = Math.max(0, mood.left - dt);
      dodo.pose = mood.left > 0 ? mood.pose : 'idle';
      dodo.pace = dodo.pose === 'cheer' ? 2 : 1.2;
      dodo.update(dt);
      refusing = Math.max(0, refusing - dt);
      dodo.rotation.y = reducedMotion() ? 0 : Math.sin(refusing * 28) * Math.min(refusing, 0.4);
    },
  };
}
