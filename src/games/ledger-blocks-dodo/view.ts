import { Box3, Group, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { LIME } from '../../engine/materials.ts';
import { approach, clamp, lerp, smoothstep, TAU } from '../../engine/math.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { toScreen } from '../../engine/project.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { Blocks, Ghost } from './blocks.ts';
import { createCabinet, type Peg } from './cabinet.ts';
import { createRoom } from './room.ts';
import {
  type BlockEvent,
  COLS,
  type Kind,
  landingRow,
  type Piece,
  ROWS,
  RULES,
  type State,
  shapeOf,
} from './sim.ts';
import { Slips, Trails } from './slips.ts';

/** One colour per level, in a loop. */
const ACCENTS = [LIME, '#4DA3FF', '#FF5C8A', '#FFB020', '#2ED573', '#A06BFF', '#00E5FF'] as const;
export const accentOf = (level: number) => ACCENTS[(level - 1) % ACCENTS.length] ?? LIME;

/** A long lens, so columns stay straight up and down. */
const LENS = 15;
const FRONT = new Vector3(0, 0.19, 1);
const FORWARD = new Vector3(0, 0, 1);

export const worldX = (col: number) => col + 0.5 - COLS / 2;
export const worldY = (row: number) => ROWS - row - 0.5;

/** Motion of a settled block on top of its place in the board. Looks only. */
interface Rest {
  /** Height still to fall, and how fast. */
  lift: number;
  speed: number;
  /** Flattened by a landing. Springs back. */
  squash: number;
  recoil: number;
}

export function createView(ctx: GameContext) {
  const { stage } = ctx;
  const { scene, camera } = stage;
  camera.fov = LENS;
  camera.near = 8;

  const room = createRoom();
  const cabinet = createCabinet();
  const blocks = new Blocks();
  const ghost = new Ghost();
  const slips = new Slips();
  const trails = new Trails();
  cabinet.root.add(blocks, ghost, slips, trails);
  const world = new Group();
  world.add(room.root, cabinet.root);
  scene.add(world);

  const rests: Rest[] = Array.from({ length: COLS * ROWS }, () => ({
    lift: 0,
    speed: 0,
    squash: 0,
    recoil: 0,
  }));
  let pegs = cabinet.arrange(true);
  let time = 0;
  let lastTick = 0;
  let overFor = 0;
  /** The whole cabinet gives a little when something heavy lands. */
  const thump = { at: 0, speed: 0 };
  /** Where the falling piece is drawn: its middle, and the turn it has yet to finish. */
  const shown = { id: -1, x: 0, y: 0, turn: 0, spin: 0 };
  let ghostKey = '';

  const box = new Box3();
  const matrix = new Matrix4();
  const at = new Vector3();
  const offset = new Vector3();
  const size = new Vector3();
  const turn = new Quaternion();

  function reset(): void {
    for (const rest of rests) rest.lift = rest.speed = rest.squash = rest.recoil = 0;
    slips.reset();
    room.react('idle', 0);
    shown.id = -1;
    overFor = 0;
    thump.at = thump.speed = 0;
  }

  function animateRests(dt: number): void {
    const step = Math.min(dt, 1 / 30);
    for (const rest of rests) {
      if (rest.lift > 0 || rest.speed !== 0) {
        rest.speed -= 95 * step;
        rest.lift += rest.speed * step;
        if (rest.lift <= 0) {
          rest.lift = 0;
          if (rest.speed < -7) rest.recoil = 2.4;
          rest.speed = rest.speed < -7 ? -rest.speed * 0.24 : 0;
        }
      }
      rest.recoil += (-900 * rest.squash - 34 * rest.recoil) * step;
      rest.squash += rest.recoil * step;
    }
    thump.speed += (-700 * thump.at - 30 * thump.speed) * step;
    thump.at += thump.speed * step;
  }

  function drawBoard(state: State): void {
    const flash = state.phase === 'clearing' ? 1.55 : 1;
    state.board.forEach((cell, i) => {
      const rest = rests[i];
      if (cell === 0 || !rest) return;
      const row = Math.floor(i / COLS);
      const tall = 1 - clamp(rest.squash, -0.2, 0.35);
      const wide = 1 + (1 - tall) * 0.25;
      // After the last piece the ledger is closed from the bottom row up.
      const closed = state.phase === 'over' ? smoothstep(0, 5, overFor * 26 - (ROWS - row)) : 0;
      const light = (state.rows.includes(row) ? flash : 1) * lerp(1, 0.36, closed);
      matrix
        .makeScale(wide, tall, wide)
        .setPosition(worldX(i % COLS), worldY(row) + rest.lift - (1 - tall) * 0.48, 0);
      blocks.put((cell - 1) as Kind, matrix, light);
    });
  }

  function drawPiece({ id, kind, turn: facing, x, y }: Piece, over: boolean, dt: number): void {
    const { w, h, cells } = shapeOf(kind, facing);
    const midX = x + w / 2 - COLS / 2;
    const midY = ROWS - y - h / 2;
    if (shown.id !== id) {
      Object.assign(shown, { id, x: midX, y: midY + 0.8, turn: facing, spin: 0 });
    }
    if (shown.turn !== facing) {
      shown.turn = facing;
      shown.spin += TAU / 4;
    }
    const calm = reducedMotion();
    shown.x = calm ? midX : approach(shown.x, midX, 38, dt);
    shown.y = calm ? midY : approach(shown.y, midY, 30, dt);
    shown.spin = calm ? 0 : approach(shown.spin, 0, 26, dt);
    // The piece that did not fit pops out in front of the cabinet.
    const out = over ? smoothstep(0, 0.22, overFor) : 0;
    turn.setFromAxisAngle(FORWARD, shown.spin - out * 0.14);
    size.setScalar(1 + out * 0.06);
    for (const [c, r] of cells) {
      offset.set(c + 0.5 - w / 2, h / 2 - r - 0.5, 0).applyQuaternion(turn);
      at.set(shown.x, shown.y, out * 1.5).add(offset);
      blocks.put(kind, matrix.compose(at, turn, size));
    }
  }

  function drawPeg(kind: Kind, peg: Peg, light: number): void {
    const { w, h, cells } = shapeOf(kind, 0);
    for (const [c, r] of cells) {
      matrix
        .makeScale(peg.size, peg.size, peg.size)
        .setPosition(peg.x + (c + 0.5 - w / 2) * peg.size, peg.y + (h / 2 - r - 0.5) * peg.size, 0.05);
      blocks.put(kind, matrix, light);
    }
  }

  function drawGhost(state: State): void {
    const { piece, board } = state;
    const row = state.phase === 'falling' ? landingRow(board, piece) : piece.y;
    ghost.visible = row > piece.y;
    if (!ghost.visible) return;
    const key = `${piece.kind} ${piece.turn}`;
    if (key !== ghostKey) {
      ghostKey = key;
      ghost.show(piece.kind, shapeOf(piece.kind, piece.turn));
    }
    ghost.position.set(piece.x - COLS / 2, ROWS - row, 0.3);
  }

  return {
    clerk: room.dodo,

    layout(): void {
      const { width, height } = stage.viewport;
      const wide = width > height * 0.95;
      pegs = cabinet.arrange(wide);
      const half = wide ? 10.8 : 6.15;
      box.min.set(-half, -1.2, -0.5);
      box.max.set(half, wide ? 22.55 : 23.75, 1);
      // On a phone held sideways the buttons sit in the corners, so the cabinet may use the full height.
      const sideways = wide && height < 500 ? { bottom: 16 - stage.insets.bottom } : {};
      if (ctx.phase !== 'menu') stage.fit(box, FRONT, sideways);
      else if (wide) stage.fit(box, new Vector3(-0.42, 0.2, 1));
      // On a phone the menu covers the lower half, so the cabinet shrinks into the upper one.
      else stage.fit(box, new Vector3(-0.3, 0.2, 1), { top: height * 0.15, bottom: height * 0.25 });
      stage.shadowArea(at.set(0, 9.5, 0), 15);
    },

    render(_prev: State, curr: State, _alpha: number, dt: number): void {
      time += dt;
      if (curr.tick < lastTick) reset();
      lastTick = curr.tick;
      const over = curr.phase === 'over';
      if (over) overFor += dt;
      animateRests(dt);

      blocks.begin();
      drawBoard(curr);
      if (curr.phase !== 'clearing') drawPiece(curr.piece, over, dt);
      if (curr.hold !== null) drawPeg(curr.hold, pegs.hold, curr.canHold ? 1 : 0.38);
      pegs.next.forEach((peg, i) => {
        const kind = curr.queue[i];
        if (kind !== undefined) drawPeg(kind, peg, 1);
      });
      blocks.end();
      drawGhost(curr);
      slips.update(dt);
      trails.update(dt);

      cabinet.root.position.y = thump.at;
      cabinet.setLevel(accentOf(curr.level), curr.lines % RULES.linesPerLevel);
      const pulse = reducedMotion() ? 0.75 : 0.62 + 0.38 * Math.sin((time * TAU) / 0.72);
      cabinet.danger.value = approach(cabinet.danger.value, curr.danger ? pulse : 0, 14, dt);
      room.update(dt, curr.lines, curr.danger);
    },

    /** Weight, bounce and paper. Sound, particles and words are up to the caller. */
    react(event: BlockEvent): void {
      const calm = reducedMotion();
      if (event.type === 'drop' && !calm) trails.show(event.piece, event.from);
      if (event.type === 'lock' && !calm) {
        thump.speed = event.hard ? -4.6 : -1.6;
        const { cells, h } = shapeOf(event.piece.kind, event.piece.turn);
        // A piece is drawn slightly behind the rules. It falls the last bit instead of jumping there.
        const behind = event.hard ? 0 : clamp(shown.y - (ROWS - event.piece.y - h / 2), 0, 1.2);
        for (const [c, r] of cells) {
          const own = rests[(event.piece.y + r) * COLS + event.piece.x + c];
          if (own) Object.assign(own, { lift: behind, speed: 0 });
          // The landing travels down into the blocks underneath.
          for (let depth = 0; depth < 4; depth++) {
            const rest = rests[(event.piece.y + r + depth) * COLS + event.piece.x + c];
            if (rest) rest.recoil = Math.max(rest.recoil, (event.hard ? 9 : 4.5) / (1 + depth * 1.4));
          }
        }
      }
      if (event.type === 'clear') {
        slips.lay(event.rows);
        room.react('cheer', 0.9);
      }
      if (event.type === 'batch') {
        room.react('cheer', 2);
        room.flare();
      }
      if (event.type === 'collapse') {
        // New row r holds what used to be `fallen` rows higher.
        let old = ROWS - 1;
        for (let row = ROWS - 1; row >= 0; row--) {
          while (event.rows.includes(old)) old--;
          for (let col = 0; col < COLS; col++) {
            const rest = rests[row * COLS + col];
            const lift = calm || old < 0 ? 0 : row - old;
            if (rest) Object.assign(rest, { lift, speed: 0, squash: 0, recoil: 0 });
          }
          old--;
        }
      }
      if (event.type === 'over') room.react('hit', 30);
    },

    /** Width of a column on screen, in CSS pixels. */
    columnPixels(): number {
      const left = toScreen(stage, at.set(0, ROWS / 2, 0)).x;
      return toScreen(stage, at.set(1, ROWS / 2, 0)).x - left;
    },
  };
}
