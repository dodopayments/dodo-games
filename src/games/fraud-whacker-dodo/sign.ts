import { Group, InstancedMesh, Matrix4 } from 'three/webgpu';
import { drawnTexture, FONT } from '../../engine/labels.ts';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { RULES } from './sim.ts';

export const SIGN = { w: 4.35, h: 1.02 };

type Mood = 'normal' | 'frenzy';

const signTexture = (text: string, ink: string, inner: string, outer: string) =>
  drawnTexture(`fw-sign-${text}`, 1024, 240, (ctx, w, h) => {
    const light = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.55);
    light.addColorStop(0, inner);
    light.addColorStop(1, outer);
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.font = `900 148px ${FONT}`;
    ctx.letterSpacing = '-4px';
    ctx.fillText(text, w / 2, h / 2 + 52, w * 0.88);
  });

function signFace(text: string, ink: string, inner: string, outer: string, parent: Group) {
  const map = signTexture(text, ink, inner, outer);
  const paint = ownClay('#8A8A8A', { rough: 0.8, map, glow: '#FFFFFF', glowStrength: 0.5 });
  paint.emissiveMap = map;
  return part(
    roundedBox(SIGN.w - 0.36, SIGN.h - 0.36, 0.04, 0.01, 1),
    paint,
    { at: [0, 0, 0.17], shadow: false },
    parent,
  );
}

/** Bulbs run clockwise around the sign from the bottom left. One lights up per whack on the way to a frenzy. */
function bulbPlaces(): Matrix4[] {
  const w = SIGN.w - 0.14;
  const h = SIGN.h - 0.14;
  const around = 2 * (w + h);
  return Array.from({ length: RULES.frenzyEvery }, (_, i) => {
    let along = (i / RULES.frenzyEvery) * around;
    const place = new Matrix4();
    const put = (x: number, y: number) => place.setPosition(x - w / 2, y - h / 2, 0.2);
    if (along < h) return put(0, along);
    along -= h;
    if (along < w) return put(along, h);
    along -= w;
    if (along < h) return put(w, h - along);
    return put(w - (along - h), 0);
  });
}

export function createSign() {
  const root = new Group();
  part(roundedBox(SIGN.w, SIGN.h, 0.32, 0.1), clay(INK, { rough: 0.4 }), {}, root);
  const faces: Record<Mood, ReturnType<typeof signFace>> = {
    normal: signFace('Fraud Whacker', '#7E1206', '#FFF0C4', '#FFC35C', root),
    frenzy: signFace('Frenzy!', '#FFE94A', '#D3123A', '#8E0A3C', root),
  };
  const places = bulbPlaces();
  const bulbs = (radius: number, material: Parameters<typeof part>[1]) => {
    const mesh = new InstancedMesh(sphere(radius, 12), material, places.length);
    places.forEach((place, i) => {
      mesh.setMatrixAt(i, place);
    });
    root.add(mesh);
    return mesh;
  };
  bulbs(0.052, clay('#6B4A32', { rough: 0.4 }));
  const lit = bulbs(0.066, clay('#FFFFFF', { glow: '#FFC45A', glowStrength: 1.8 }));

  return {
    root,
    setMood(mood: Mood) {
      faces.normal.visible = mood === 'normal';
      faces.frenzy.visible = mood === 'frenzy';
    },
    setBulbs(count: number) {
      lit.count = count;
      lit.visible = count > 0;
    },
  };
}
