import { Group, type Object3D } from 'three/webgpu';

/**
 * Keeps one 3D object per sim entity. Entities are matched by `id` between frames, objects are reused by
 * `kind`, and anything that left the state is hidden and kept for the next one of its kind.
 */
export class Pool<T extends { id: number }, O extends Object3D = Object3D> extends Group {
  private readonly live = new Map<number, { object: O; kind: string }>();
  private readonly spare = new Map<string, O[]>();
  private readonly make: (item: T) => O;
  private readonly kind: (item: T) => string;

  constructor(make: (item: T) => O, kind: (item: T) => string = () => '') {
    super();
    this.make = make;
    this.kind = kind;
  }

  /** The object standing in for an entity, if it is on screen. */
  get(id: number): O | undefined {
    return this.live.get(id)?.object;
  }

  /** Calls `place` for every current entity, with its previous step for blending (itself when it is new). */
  sync(prev: readonly T[], curr: readonly T[], place: (object: O, item: T, before: T) => void): void {
    const before = new Map(prev.map((item) => [item.id, item]));
    const seen = new Set<number>();
    for (const item of curr) {
      seen.add(item.id);
      let entry = this.live.get(item.id);
      if (!entry) {
        const kind = this.kind(item);
        const object = this.spare.get(kind)?.pop() ?? this.make(item);
        entry = { object, kind };
        object.visible = true;
        this.add(object);
        this.live.set(item.id, entry);
      }
      place(entry.object, item, before.get(item.id) ?? item);
    }
    for (const [id, { object, kind }] of this.live) {
      if (seen.has(id)) continue;
      object.visible = false;
      this.live.delete(id);
      const spare = this.spare.get(kind);
      if (spare) spare.push(object);
      else this.spare.set(kind, [object]);
    }
  }
}
