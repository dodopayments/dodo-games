import {
  cos,
  dot,
  exp,
  max,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  positionLocal,
  sin,
  smoothstep,
  sqrt,
  color as tint,
  uniform,
  vec3,
} from 'three/tsl';
import { BackSide, Mesh, MeshBasicNodeMaterial, SphereGeometry, Vector3 } from 'three/webgpu';
import { approach } from '../../engine/math.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { GameContext } from '../../engine/runtime.ts';

/** How fast the ground passes below, in radians per second. */
const ORBIT = 0.0065;
/** Where the light on the Earth comes from. Everything to its right falls into dusk. */
const DAYLIGHT = new Vector3(-0.72, 0.66, 0.18).normalize();

/**
 * The Earth from low orbit, the thin air on its edge, the sun and the stars, all worked out per pixel on one
 * sphere around the camera. The planet has radius 1 and the camera floats just above its north side.
 */
export function createOrbit({ stage }: GameContext) {
  const spin = uniform(0);
  /** How far below eye level the horizon sits, in radians. */
  const dip = uniform(0.45);
  const sun = uniform(new Vector3(0, 0, -1));

  const look = positionLocal.normalize().toVar();
  const height = cos(dip).reciprocal().toVar();
  const above = look.y.add(sin(dip)).toVar();
  const toward = height.mul(look.y).toVar();
  const gap = toward.mul(toward).sub(height.mul(height).sub(1));
  const distance = toward.negate().sub(sqrt(max(gap, 0)));
  const ground = vec3(0, height, 0).add(look.mul(distance)).toVar();

  const place = vec3(
    ground.x,
    ground.y.mul(cos(spin)).sub(ground.z.mul(sin(spin))),
    ground.y.mul(sin(spin)).add(ground.z.mul(cos(spin))),
  ).toVar();
  const relief = mx_fractal_noise_float(place.mul(3.1).add(vec3(4.2, 0, 1.7)), 5).toVar();
  const warp = mx_noise_float(place.mul(7)).mul(0.35);
  const weather = mx_fractal_noise_float(place.mul(vec3(9, 13, 13)).add(warp), 4).toVar();

  const sea = mix(tint('#0B3C8C'), tint('#1A63BE'), relief.mul(0.8).add(0.75).clamp(0, 1));
  const coast = smoothstep(0.02, 0.1, relief);
  const soil = mix(tint('#2E7A5A'), tint('#A98F5C'), smoothstep(0.14, 0.42, relief));
  const land = mix(mix(sea, tint('#2C93C4'), coast), soil, smoothstep(0.1, 0.16, relief));
  const cloud = smoothstep(0.08, 0.55, weather).mul(0.5);
  const day = smoothstep(-0.25, 0.75, dot(ground, vec3(...DAYLIGHT.toArray())));
  const lit = mix(land, tint('#DCEBFF'), cloud).mul(mix(tint('#1D2C66'), tint('#FFF6E6'), day));
  /** 0 looking straight down, 1 along the surface, where the air is thickest. */
  const grazing = dot(ground, look).add(1).clamp(0, 1).toVar();
  const air = grazing.mul(grazing).mul(grazing);
  const facing = max(dot(look, sun), 0).toVar();
  const warm = facing.pow(110).toVar();
  const rim = mix(tint('#5CB8FF'), tint('#FFC98A'), warm);
  const planet = mix(lit, rim, air.mul(0.94).add(0.05)).toVar();

  const heaven = mix(tint('#0E2A6B'), tint('#050B2A'), smoothstep(0, 0.12, above));
  const halo = exp(max(above, 0).mul(-70));
  const star = smoothstep(0.6, 0.74, mx_noise_float(look.mul(300))).mul(smoothstep(0.008, 0.04, above));
  const disc = smoothstep(0.99984, 0.99989, facing);
  const flare = facing.pow(3200).mul(0.75).add(facing.pow(500).mul(0.3));
  const space = heaven
    .add(rim.mul(halo).mul(1.05))
    .add(tint('#FFB861').mul(flare))
    .add(tint('#FFF4DC').mul(disc).mul(2))
    .add(vec3(star.mul(0.9)));

  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  material.colorNode = mix(planet, space, smoothstep(-0.0012, 0.0012, above));
  const dome = new Mesh(new SphereGeometry(420, 48, 32), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  stage.scene.add(dome);

  const goal = { dip: 0.45, sun: new Vector3() };

  return {
    /** Puts the horizon a given share of the screen height below its top, for a camera looking down by `pitch`. */
    aim(pitch: number, horizon: number): void {
      const { camera, viewport } = stage;
      const half = Math.tan((camera.fov * Math.PI) / 360);
      goal.dip = pitch - Math.atan((1 - horizon * 2) * half);
      const side = Math.atan(half * (viewport.width / viewport.height) * 0.62);
      const up = -goal.dip + Math.atan(half) * horizon;
      goal.sun.set(-Math.sin(side) * Math.cos(up), Math.sin(up), -Math.cos(side) * Math.cos(up));
    },

    update(dt: number, drift: number): void {
      const rate = reducedMotion() ? 1000 : 4.5;
      dip.value = approach(dip.value, goal.dip, rate, dt);
      sun.value.lerp(goal.sun, Math.min(1, rate * dt)).normalize();
      if (!reducedMotion()) spin.value += dt * ORBIT;
      dome.position.copy(stage.camera.position);
      dome.rotation.y = drift;
    },
  };
}
