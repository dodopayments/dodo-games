import { Group, Vector3 } from 'three/webgpu';
import { coin } from '../../engine/models/props.ts';
import { bake } from '../../engine/models/shapes.ts';

const COUNT = 36;
const SECONDS = 0.52;

/** Gold coins that arc from a paying customer into the till. */
export class CoinFlight extends Group {
  private readonly flights: { model: Group; from: Vector3; to: Vector3; age: number; lift: number }[];
  private next = 0;

  constructor() {
    super();
    const model = bake(coin());
    this.flights = Array.from({ length: COUNT }, (_, i) => {
      const copy = model.clone();
      copy.visible = false;
      this.add(copy);
      return {
        model: copy,
        from: new Vector3(),
        to: new Vector3(),
        age: SECONDS,
        lift: 0.9 + (i % 5) * 0.22,
      };
    });
  }

  toss(from: Vector3, to: Vector3, count: number): void {
    for (let i = 0; i < count; i++) {
      const flight = this.flights[this.next];
      this.next = (this.next + 1) % COUNT;
      if (!flight) return;
      flight.from.copy(from);
      flight.to.copy(to);
      flight.to.x += ((i % 3) - 1) * 0.22;
      flight.age = -i * 0.055;
    }
  }

  update(dt: number): void {
    for (const flight of this.flights) {
      const { model, from, to, lift, age } = flight;
      model.visible = age >= 0 && age < SECONDS;
      flight.age = Math.min(SECONDS, age + dt);
      if (!model.visible) continue;
      const t = age / SECONDS;
      model.position.lerpVectors(from, to, t);
      model.position.y += Math.sin(t * Math.PI) * lift;
      model.rotation.y = t * 11 + lift * 7;
      model.scale.setScalar(0.46 - t * 0.14);
    }
  }
}
