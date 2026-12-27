import { Box3, Group, Vector3 } from 'three/webgpu';
import { clay, INK } from '../../engine/materials.ts';
import { approach } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { cone, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { Airport, DESK } from './airport.ts';
import { BOARD, Board } from './board.ts';
import { Cash } from './cash.ts';
import { RULES, type State, secondsLeft } from './sim.ts';

/** A cashier's green eyeshade and a bow tie. */
function teller(): Dodo {
  const dodo = new Dodo();
  const visor = group([0, 0.4, 0], dodo.head);
  visor.rotation.z = 0.16;
  part(cylinder(0.235, 0.27, 0.075, 32), clay(INK, { rough: 0.6 }), {}, visor);
  part(
    cylinder(0.3, 0.3, 0.03, 32),
    clay('#17A673', { rough: 0.25 }),
    { at: [0.17, -0.02, 0], scale: [0.95, 1, 0.95] },
    visor,
  );
  const tie = group([0.5, 0.22, 0], dodo.body);
  const silk = clay('#FF4757', { rough: 0.5 });
  for (const side of [-1, 1]) {
    part(cone(0.13, 0.24, 16), silk, { at: [0, 0, side * 0.13], turn: [-side * (Math.PI / 2), 0, 0] }, tie);
  }
  part(sphere(0.06, 12), silk, { at: [0.02, 0, 0] }, tie);
  return dodo;
}

/** How far in front of the desk the customer stands. */
const HAND_Z = 2.6;
/** Heights on tall screens: the bottom of the desk's sign, the foot of the board and its top. */
const PORTRAIT = { sign: 0.45, board: 4.85, top: 4.85 + BOARD.height } as const;

export function createView(ctx: GameContext) {
  const { stage } = ctx;
  const { scene } = stage;
  const airport = new Airport();
  const board = new Board();
  const dodo = teller();
  const paidIn = new Cash();
  const paidOut = new Cash();
  const posts = new Group();
  for (const x of [-3.4, 3.4]) {
    part(
      cylinder(0.12, 0.12, 9, 16),
      clay('#E8B64C', { metal: 0.6, rough: 0.35 }),
      { at: [x, 0, -0.3] },
      posts,
    );
  }
  const tray = part(
    roundedBox(4.4, 0.08, 1.15, 0.035, 2),
    clay('#0E5650', { rough: 0.6 }),
    { at: [0, DESK.top + 0.02, 0.5] },
    scene,
  );
  dodo.rotation.y = -Math.PI / 2;
  scene.add(airport, board, posts, dodo, paidIn, paidOut);

  const box = new Box3();
  const at = new Vector3();
  /** Middle of the tray, where the customer's money lies. */
  let desk = 0;
  /** Height of the customer's hand, out of the picture or behind the keypad. */
  let hand = 0;
  /** Question whose money is on the tray. */
  let served = 0;

  function layout(): void {
    const { width, height } = stage.viewport;
    const tall = height > width;
    board.position.set(tall ? 0 : -2.1, tall ? PORTRAIT.board : 2.95, -0.75);
    posts.position.set(board.position.x, board.position.y - 4, board.position.z);
    dodo.position.set(tall ? -2.85 : 5, tall ? 0.95 : 1.05, tall ? -0.95 : -1.1);
    dodo.scale.setScalar(tall ? 1.95 : 2);
    desk = tall ? 1.5 : -2.1;
    hand = tall ? -7 : -1.6;
    tray.position.x = desk;
    airport.clocks.visible = !tall;
    airport.clocks.position.set(5, 6.15, -1.1);
    // The keypad covers the front of the desk unless the screen is tall enough for both.
    const { insets } = stage;
    const free = (height - insets.top - insets.bottom) / (width - insets.left - insets.right);
    airport.sign.visible = tall && free * BOARD.width > PORTRAIT.top - PORTRAIT.sign;
    airport.sign.position.set(0, 0.92, DESK.front);
    airport.globe.position.set(tall ? 4.15 : 2.75, DESK.top, tall ? -0.05 : 0.2);
    airport.globe.scale.setScalar(tall ? 0.75 : 0.85);
    const side = BOARD.width / 2;
    if (tall) {
      box.min.set(-side, airport.sign.visible ? PORTRAIT.sign : 1.35, -0.6);
      box.max.set(side, PORTRAIT.top, 0.6);
    } else {
      box.min.set(-2.1 - side, 1.45, -0.6);
      box.max.set(7, 2.95 + BOARD.height, 0.6);
    }
    // Behind the start menu the board stands clear of the words on the left.
    const aside = ctx.phase === 'menu' && !tall ? Math.max(width * 0.24, 250) : 0;
    stage.fit(box, new Vector3(0, 0.12, 1), { left: aside });
    stage.shadowArea(at.set(0, 3, 0), 9);
  }

  /** Money comes in from the customer, and goes to the till or back to the customer depending on the answer. */
  function moveCash(state: State, dt: number): void {
    const { question, verdict } = state;
    const lying = DESK.top + 0.32;
    if (served !== state.number) {
      served = state.number;
      paidIn.position.set(0, reducedMotion() ? lying : hand, reducedMotion() ? 0.5 : HAND_Z);
      paidOut.position.set(0, lying, -2.4);
    }
    paidIn.show(question.from);
    paidOut.show(question.to);
    paidIn.position.x = desk - 1.1;
    paidOut.position.x = desk + 1.1;
    const right = verdict === 'right';
    const back = verdict !== null && !right;
    paidIn.position.z = approach(paidIn.position.z, back ? HAND_Z : right ? -2.4 : 0.5, 11, dt);
    paidIn.position.y = approach(paidIn.position.y, back ? hand : lying, 13, dt);
    paidOut.position.z = approach(paidOut.position.z, right ? 0.5 : -2.4, 14, dt);
    paidIn.visible = !back || paidIn.position.y > hand + 0.05;
    paidOut.visible = right;
  }

  return {
    layout,

    /** Customers are counted from one in every run, so the last run's first customer must not be mistaken for this one's. */
    reset(): void {
      served = 0;
    },

    render(_prev: State, curr: State, _alpha: number, passed: number) {
      const dt = ctx.phase === 'paused' ? 0 : passed;
      airport.update(dt);
      // Nobody gets to do the sum while the clock is stopped.
      board.update(curr, passed, ctx.phase === 'paused');
      moveCash(curr, dt);
      const late = curr.phase === 'ask' && secondsLeft(curr) <= RULES.hurry;
      dodo.pose =
        curr.phase === 'closed' || curr.verdict === 'wrong' || curr.verdict === 'late'
          ? 'hit'
          : curr.verdict === 'right'
            ? 'cheer'
            : late
              ? 'run'
              : 'idle';
      dodo.pace = curr.verdict === 'right' ? 2.4 : late ? 2.8 : 1.2;
      dodo.update(dt);
    },

    freeze: () => board.freeze(),
    answerAt: () => board.answerAt(),
    lampsAt: () => board.lampsAt(),
    dodoAt: () => new Vector3(dodo.position.x, dodo.position.y + 3.3, 0.6),
  };
}
