import { Box3, Color, type Mesh, Vector3 } from 'three/webgpu';
import { clay, ownClay } from '../../engine/materials.ts';
import { clamp, lerp } from '../../engine/math.ts';
import { cylinder, group, part, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { CoinFlight } from './coins.ts';
import { LOOKS, VIP } from './looks.ts';
import { type Mood, Person } from './person.ts';
import { createShop, DOOR, WALL_Z } from './shop.ts';
import { type Customer, charge, nextArrival, nextIsVip, RULES, type State } from './sim.ts';
import { Till } from './till.ts';

type Spot = [x: number, z: number];

/** Where people stand, front first. The line runs off to the side on wide screens and zigzags back on tall ones. */
const LINE: { wide: Spot[]; tall: Spot[] } = {
  wide: [
    [0, 0.35],
    [1.7, -0.45],
    [2.95, -1.25],
    [4.15, -2.05],
    [5.3, -2.9],
  ],
  tall: [
    [0.5, 0.2],
    [-0.95, -1.3],
    [0.95, -2.75],
    [-0.85, -4.1],
    [1, -5.4],
  ],
};
/** The mats warm up towards the end of the line: a customer on the last one means the shop is full. */
const MATS = ['#F6E9CF', '#F6E9CF', '#F6E9CF', '#F3BC70', '#EC8274'] as const;
const FULL = '#FF3B2F';
/** Out of the picture on the left, through the gap between the shelves and the counter. */
const EXIT: Spot = [-11, 0.85];
/** The next customer sets off from the door this long before they join the line, in milliseconds. */
const LEAD = 950;
/** The shop's soft light, which an Instant Settlement warms up for a moment. */
export const LIGHT = { sky: '#FFF1DA', intensity: 1.15 } as const;
/** On shorter walks, like moving up one place, people keep facing the till. */
const FACING = 2.4;
/** Seconds after an Instant Settlement before the line's places are free. */
const CLEARED = 0.8;
/** Units per second. */
const WALK = { min: 2.6, max: 11, happy: 6.5, cross: 7.5 } as const;

/** One person's walk through the shop, in floor coordinates. */
interface Walker {
  person: Person;
  x: number;
  z: number;
  speed: number;
  turn: number;
}

/** Anyone on their feet in the shop, in the queue or not. */
interface Visitor extends Customer {
  mood: Mood;
  /** Place in the queue. */
  place: number;
  /** Since they left the queue. */
  seconds: number;
}

const newcomer = (id: number, vip: boolean, place = 0): Visitor => ({
  id,
  vip,
  place,
  pays: 'card',
  patience: 1,
  misses: 0,
  mood: 'arriving',
  seconds: 0,
});

/** Queue, people leaving, and the next customer on their way from the door. */
function visitors(state: State): Visitor[] {
  const all: Visitor[] = state.queue.map((c, place) => ({ ...c, mood: 'waiting', place, seconds: 0 }));
  for (const leaver of state.leaving) all.push({ ...leaver, place: -1 });
  if (state.phase === 'open' && nextArrival(state) < LEAD)
    all.push(newcomer(state.nextId, nextIsVip(state), state.queue.length));
  return all;
}

const lookOf = (visitor: Visitor) => (visitor.vip ? 'vip' : String((visitor.id * 4) % LOOKS.length));

const DAYLIGHT = new Color(LIGHT.sky);
const GOLDEN = new Color('#FFB52E');

export function createView(ctx: GameContext) {
  const { stage } = ctx;
  const { scene } = stage;
  const shop = createShop();
  const till = new Till();
  const coins = new CoinFlight();
  scene.add(shop.root, till, coins);

  const mats = MATS.map((paint) => {
    const mat = group([0, 0, 0], scene);
    part(
      cylinder(0.6, 0.6, 0.02, 40),
      clay('#FFFFFF', { rough: 0.9 }),
      { at: [0, 0.01, 0], shadow: false },
      mat,
    );
    const face = ownClay(paint, { rough: 0.9, glow: FULL, glowStrength: 0 });
    part(cylinder(0.52, 0.52, 0.024, 40), face, { at: [0, 0.012, 0], shadow: false }, mat);
    return { mat, face };
  });

  const wave: Mesh = part(
    torus(1, 0.06),
    ownClay('#FFC629', { glow: '#FFC629', glowStrength: 1.6, opacity: 0.99 }),
    { turn: [-Math.PI / 2, 0, 0], shadow: false },
    scene,
  );
  wave.visible = false;
  let waveAge = Infinity;
  /** Golden light over the whole shop after an Instant Settlement, 1 to 0. */
  let warmth = 0;
  const ambient = new Color();

  const people = new Pool<Visitor, Person>(
    (visitor) => new Person(visitor.vip ? VIP : (LOOKS[Number(lookOf(visitor))] ?? VIP), visitor.vip),
    lookOf,
  );
  scene.add(people);
  /** By customer number. */
  const walkers = new Map<number, Walker>();
  // Everyone is built up front, so nobody's first visit costs a frame.
  const cast = Array.from({ length: LOOKS.length + 4 }, (_, i) => newcomer(i + 1, i >= LOOKS.length));
  people.sync(cast, cast, (person, visitor) => person.pose({ ...visitor, front: true, speed: 0 }, 0));
  people.sync([], [], () => {});

  let line = LINE.wide;
  const box = new Box3();
  const at = new Vector3();
  const spot = (index: number): Spot => line[clamp(index, 0, line.length - 1)] ?? [0, 0];

  function layout(): void {
    const { width, height } = stage.viewport;
    const tall = height > width;
    line = tall ? LINE.tall : LINE.wide;
    mats.forEach(({ mat }, i) => {
      const [x, z] = spot(i);
      mat.position.set(x, 0, z);
    });
    if (tall) {
      till.place(0.95, -0.85, 0.5);
      box.min.set(-1.75, 0.5, -5.6);
      box.max.set(1.95, 3, 2.5);
      stage.fit(box, new Vector3(0, 0.72, 1));
      stage.shadowArea(at.set(0, 0, -1.6), 7);
      return;
    }
    till.place(-1.5, -2.8, 0.42);
    box.min.set(-3.6, 0.7, -2.9);
    box.max.set(5.8, 3.25, 2.7);
    stage.fit(box, new Vector3(0, 0.36, 1));
    stage.shadowArea(at.set(0.6, 0, -1.8), 9.5);
  }

  /** The door is out of the picture on tall screens, so people step in from beside the line. */
  const entrance = (): Spot => (line === LINE.tall ? [3.6, -6.8] : [DOOR.x, WALL_Z + 0.9]);

  const doorstep = (): Spot => (line === LINE.tall ? [2.75, -6.6] : [DOOR.x + 0.3, WALL_Z + 2.2]);

  function enter(id: number, person: Person): Walker {
    // The first customer is already at the till when the shop opens.
    const [x, z] = id === 1 ? spot(0) : entrance();
    const walker = { person, x, z, speed: 0, turn: 0 };
    walkers.set(id, walker);
    person.reset();
    return walker;
  }

  /** Moves towards a spot, brisk when it is far and easing in at the end. */
  function walk(walker: Walker, [x, z]: Spot, min: number, max: number, dt: number): void {
    const dx = x - walker.x;
    const dz = z - walker.z;
    const distance = Math.hypot(dx, dz);
    const pace = Math.min(clamp(distance * 7, min, max), distance / Math.max(dt, 1e-4));
    if (distance > 0.001) {
      walker.x += (dx / distance) * pace * dt;
      walker.z += (dz / distance) * pace * dt;
    }
    walker.speed = distance > 0.02 ? pace : 0;
    const heading = distance > FACING ? Math.atan2(dx, dz) : 0;
    walker.turn += (heading - walker.turn) * (1 - Math.exp(-12 * dt));
  }

  /**
   * Nobody may walk out through the people still in line. On wide screens the line runs back and to the right, so
   * going straight left passes behind it. On tall ones the next in line always comes from the other side.
   */
  function wayOut({ x, z }: Walker): Spot {
    if (line === LINE.tall) return [x < 0 ? -9 : 9, z];
    return x > -2 ? [EXIT[0], z] : EXIT;
  }

  const coinGoal = new Vector3();

  /** Middle of the payment a visitor is holding, or was holding when they left. */
  function tenderAt(id: number, out: Vector3): Vector3 {
    const person = people.get(id);
    if (!person) return out.set(spot(0)[0], 2.5, spot(0)[1]);
    return out.set(person.position.x, person.tenderHeight, person.position.z);
  }

  return {
    layout,

    /** Customer numbers start over with every run, so nobody may carry on where the last run's namesake stood. */
    reset(): void {
      people.sync([], [], () => {});
      walkers.clear();
    },

    render(prev: State, curr: State, alpha: number, passed: number) {
      // The rules stand still while paused, so whoever is halfway through a jump or a walk has to as well.
      const dt = ctx.phase === 'paused' ? 0 : passed;
      const cheering = curr.leaving.some(({ mood, seconds }) => mood === 'settled' && seconds < CLEARED);
      const present = visitors(curr);
      // A new stage brings more VIPs, which can make one of somebody already held up at the door.
      people.sync(
        [],
        present.filter(({ id, vip }) => people.get(id)?.vip === vip),
        () => {},
      );
      people.sync(visitors(prev), present, (person, visitor, before) => {
        const walker = walkers.get(visitor.id) ?? enter(visitor.id, person);
        if (walker.person !== person) {
          walker.person = person;
          person.reset();
        }
        const { mood, place, seconds } = visitor;
        // Nobody can join a full queue. They stand at the door until there is room.
        let goal = place < RULES.queue ? spot(place) : doorstep();
        // Nor do they push through people still cheering about a settlement.
        if (cheering) goal = walker.z < doorstep()[1] ? doorstep() : [walker.x, walker.z];
        if (mood === 'waiting' || mood === 'arriving') walk(walker, goal, WALK.min, WALK.max, dt);
        else if (mood === 'lost') walk(walker, wayOut(walker), WALK.cross, WALK.cross, dt);
        else {
          // A served customer clears the counter at once. After a settlement everybody cheers on the spot first.
          const pace = WALK.happy * clamp((seconds - (mood === 'settled' ? 0.36 : -0.1)) / 0.3, 0, 1);
          walk(walker, wayOut(walker), pace, pace, dt);
        }
        person.position.set(walker.x, 0, walker.z);
        person.rotation.y = walker.turn;
        const patience = lerp(before.patience, visitor.patience, alpha);
        const front = place === 0;
        person.pose({ mood, pays: visitor.pays, patience, front, speed: walker.speed, seconds }, dt);
      });

      const waiting = curr.queue.length;
      const throb = reducedMotion() ? 0.5 : 0.5 + Math.sin(curr.tick * 0.2) * 0.5;
      mats.forEach(({ face }, i) => {
        const hot = waiting >= RULES.crowded && i >= RULES.crowded - 1 && i < waiting;
        face.emissiveIntensity = hot ? 0.25 + throb * 0.5 : 0;
      });
      waveAge += dt;
      wave.visible = waveAge < 0.9;
      if (wave.visible) {
        const t = waveAge / 0.9;
        wave.scale.setScalar(0.5 + (1 - (1 - t) ** 3) * 9);
        (wave.material as ReturnType<typeof ownClay>).opacity = 1 - t;
      }
      if (warmth > 0) {
        warmth = Math.max(0, warmth - dt / 1.5);
        const glow = warmth * warmth * (3 - 2 * warmth);
        stage.setAmbient(ambient.copy(DAYLIGHT).lerp(GOLDEN, glow), LIGHT.intensity + glow * 1.7);
      }
      coins.update(dt);
      till.update(charge(curr.combo), curr.phase === 'closed', dt);
      shop.update(curr.phase === 'closed', dt);
    },

    tenderAt,
    tillAt: (out: Vector3) => till.mouth(out),
    /** Where a customer's chest is, for news about them that must not cover what they hold. */
    chestAt: (id: number, out: Vector3): Vector3 =>
      out.set(people.get(id)?.position.x ?? spot(0)[0], 1.15, (people.get(id)?.position.z ?? 0) + 0.4),
    served(id: number, count: number) {
      till.ring();
      if (!reducedMotion()) coins.toss(tenderAt(id, at), till.mouth(coinGoal), count);
    },
    declined(id: number) {
      people.get(id)?.refuse();
      till.refuse();
    },
    settled(ids: number[]) {
      till.celebrate();
      if (reducedMotion()) return;
      for (const id of ids) coins.toss(tenderAt(id, at), till.mouth(coinGoal), 6);
      const [x, z] = spot(0);
      wave.position.set(x, 0.08, z);
      waveAge = 0;
      warmth = 1;
    },
  };
}
