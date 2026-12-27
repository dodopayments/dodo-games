import './style.css';
import { Vector3 } from 'three/webgpu';
import { fieldFor } from '../../engine/field.ts';
import { startGame } from '../../engine/runtime.ts';
import type { Offer } from '../../engine/shell.ts';
import { autoplay } from './autoplay.ts';
import {
  type Command,
  canBuy,
  createState,
  type DefenseEvent,
  FIELD_H,
  type Purchase,
  priceOf,
  RULES,
  type State,
  step,
  UPGRADES,
  waveName,
} from './sim.ts';
import { byUrgency, neighbour } from './targeting.ts';
import { createView } from './view.ts';

/** Steps between the last bot falling and the shop opening, so the cleared plate can be enjoyed. */
const SHOP_DELAY = 66;

/** For credits from 10,000 up, which written out push the numbers into the buttons on a narrow phone. */
const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });

const OFFERS: (Pick<Offer, 'title' | 'text' | 'icon' | 'color'> & { id: Purchase })[] = [
  {
    id: 'firewall',
    title: 'Firewall turret',
    text: 'Shoots nearest bot',
    icon: 'fire',
    color: '#C6FE1E',
  },
  { id: 'limiter', title: 'Rate limiter', text: 'Slows every bot', icon: 'hold', color: '#FF9A6B' },
  {
    id: 'honeypot',
    title: 'Honeypot decoy',
    text: 'Traps nearby bots',
    icon: 'key',
    color: '#FFC53D',
  },
  {
    id: 'shield',
    title: 'CDN shield',
    text: 'Absorbs core hits',
    icon: 'shield',
    color: '#7CC0FF',
  },
  { id: 'heal', title: 'Reboot core', text: 'Restores 30% integrity', icon: 'heart', color: '#FF8A94' },
];

void startGame<State, Command[], DefenseEvent>({
  slug: 'ddos-defense-dodo',
  tone: 'light',
  look: {
    sky: ['#C3D9EE', '#DCE8F3'],
    fog: { color: '#D3E2F0', near: 44, far: 128 },
    sun: { color: '#FFE9CC', intensity: 2.7, from: [-13, 16, 7] },
    ambient: { sky: '#CFE1F7', ground: '#A9BBD0', intensity: 1 },
    reflections: 0.3,
    bloom: { strength: 0.35 },
    vignette: 0.12,
  },
  song: {
    bpm: 112,
    root: 45,
    scale: 'lydian',
    chords: [0, 0, 4, 1],
    bass: [0, null, null, 0, null, 4, null, null],
    lead: [7, null, 11, null, 9, null, null, 8, null, 7, null, 4, null, null, 6, null],
    leadWave: 'sine',
    kick: 'x...x...',
    hat: '..x...xx',
    snare: '......x.',
    gain: 0.42,
  },
  cues: {
    pop: [
      { wave: 'sine', from: 320, to: 940, length: 0.09, gain: 0.3 },
      { wave: 'noise', from: 2400, length: 0.05, gain: 0.16, filter: 'highpass' },
      { wave: 'triangle', from: 1500, at: 0.05, length: 0.07, gain: 0.07 },
    ],
    clank: [
      { wave: 'square', from: 620, to: 430, length: 0.06, gain: 0.07 },
      { wave: 'triangle', from: 1860, length: 0.18, gain: 0.09 },
      { wave: 'noise', from: 5200, length: 0.03, gain: 0.12 },
    ],
    bolt: [
      { wave: 'sawtooth', from: 1250, to: 300, length: 0.1, gain: 0.05 },
      { wave: 'sine', from: 900, to: 260, length: 0.09, gain: 0.08 },
    ],
    glug: [
      { wave: 'sine', from: 270, to: 120, length: 0.12, gain: 0.24 },
      { wave: 'sine', from: 170, to: 430, at: 0.1, length: 0.11, gain: 0.2 },
    ],
    glass: [
      { wave: 'triangle', from: 1568, length: 0.32, gain: 0.14 },
      { wave: 'sine', from: 2349, at: 0.02, length: 0.4, gain: 0.07 },
      { wave: 'noise', from: 6200, length: 0.07, gain: 0.1, filter: 'highpass' },
    ],
    breach: [
      { wave: 'sine', from: 150, to: 42, length: 0.36, gain: 0.44 },
      { wave: 'noise', from: 520, length: 0.24, gain: 0.34, filter: 'lowpass' },
      { wave: 'square', from: 392, at: 0.05, length: 0.1, gain: 0.06 },
      { wave: 'square', from: 311, at: 0.18, length: 0.16, gain: 0.06 },
    ],
  },
  setup(ctx) {
    const { shell, input, audio, fx, haptics, analytics } = ctx;
    const view = createView(ctx);
    const blocked = shell.stat('score', 'Blocked', { main: true });
    const credits = shell.stat('credits', 'Credits');
    const wave = shell.stat('wave', 'Wave');
    const best = shell.stat('best', 'Best', { extra: true });
    const integrity = shell.meter('Core');
    const commands = ctx.queue<Command>();

    let state: State | null = null;
    /** Bot the keyboard is on, and whether the player picked it over the most urgent one. */
    let marked: number | null = null;
    let chosen = false;
    let byKeys = false;
    let shopAt = Infinity;

    /** Sounds climb with the wave, up to wave 20. */
    const threat = (base = 1) => base * (1 + Math.min(state?.wave ?? 1, 20) * 0.03);

    const press = (x: number, y: number) => {
      if (state?.phase !== 'wave') return;
      byKeys = false;
      audio.play('tap', { pitch: threat(), volume: 0.5 });
      view.pressAt(x, y);
      const id = view.botAt(state, x, y);
      if (id !== null) commands.push({ type: 'pop', id });
    };
    let heard = false;
    input.onPress((p) => {
      heard = true;
      view.setAim(p.touch ? null : p);
      press(p.x, p.y);
    });
    // The shared input follows one finger. Here every finger pops, as in the original.
    shell.root.addEventListener('pointerdown', (e) => {
      if (!heard && input.active && e.pointerType === 'touch') press(e.clientX, e.clientY);
      heard = false;
    });
    input.onMove((p) => {
      if (p.touch) return;
      byKeys = false;
      view.setAim(p);
    });

    /** Keeps the marker on the player's own pick while it lives, otherwise on the most urgent bot. */
    const retarget = (current: State) => {
      const alive = current.bots.some(({ id }) => id === marked);
      if (!alive) chosen = false;
      if (!alive || !chosen) marked = byUrgency(current)[0]?.id ?? null;
      view.setMarked(byKeys ? marked : null);
    };
    const arrows: [string[], number, number][] = [
      [['ArrowLeft', 'KeyA'], -1, 0],
      [['ArrowRight', 'KeyD'], 1, 0],
      [['ArrowUp', 'KeyW'], 0, -1],
      [['ArrowDown', 'KeyS'], 0, 1],
    ];
    for (const [keys, dx, dy] of arrows) {
      input.onKey(
        keys,
        () => {
          if (!state) return;
          byKeys = true;
          const from = state.bots.find(({ id }) => id === marked);
          const next = from && neighbour(state, from, dx, dy);
          if (next) {
            marked = next.id;
            chosen = true;
            audio.play('tick', { volume: 0.6 });
          }
          retarget(state);
        },
        { repeat: true },
      );
    }
    input.onKey(['Space', 'Enter'], () => {
      if (state?.phase !== 'wave') return;
      byKeys = true;
      retarget(state);
      audio.play('tap', { pitch: threat(), volume: 0.5 });
      view.pressMarked();
      if (marked !== null) commands.push({ type: 'pop', id: marked });
    });

    function openShop(current: State): void {
      ctx.dialog({
        id: 'shop',
        title: 'Upgrades',
        offers: {
          items: OFFERS.map(({ id, text, ...offer }) => {
            const level = id === 'heal' ? null : current.levels[id];
            const full = id === 'heal' ? current.health >= RULES.health : level === UPGRADES[id].max;
            return {
              ...offer,
              id,
              text: level === null ? text : `Lv ${level}. ${text}`,
              price: full
                ? id === 'heal'
                  ? 'Full'
                  : 'Max'
                : priceOf(id, current.levels).toLocaleString('en-US'),
              disabled: !canBuy(current, id),
            };
          }),
          onPick: (id) => commands.push({ type: 'buy', what: id as Purchase }),
        },
        actions: [
          {
            label: 'Deploy defenses',
            main: true,
            run: () => {
              ctx.closeDialog();
              commands.push({ type: 'next' });
            },
          },
        ],
      });
    }

    function share(run: State): void {
      const text = `I blocked ${run.score} DDoS bots and survived to wave ${run.wave} defending the Dodo gateway! \u{1F6E1}\uFE0F #GatewayDefender #DodoPayments`;
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      analytics.share('twitter');
    }

    const at = new Vector3();
    const payOut = (from: Vector3) => {
      const target = document.getElementById('credits');
      const box = target?.getBoundingClientRect();
      if (!target || !box) return;
      view.flyCoin(from, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, () => {
        audio.play('coin', { pitch: 1 + (state?.multiplier ?? 1) * 0.05, volume: 0.6 });
        target.animate([{ transform: 'scale(1.22)' }, { transform: 'scale(1)' }], 180);
      });
    };

    return {
      menu: () => ({
        body: "Our MoR just got DDoS'ed. Pop the bots before they reach the server core, bank credits on overkill streaks, and upgrade your defenses between every wave.",
        start: 'Initiate defense',
        facts: [
          ...(ctx.best > 0 ? [{ label: 'Best', value: ctx.best.toLocaleString('en-US') }] : []),
          { label: 'Bot', value: 'one tap' },
          { label: 'Flooder', value: 'fast' },
          { label: 'Botnet', value: 'armored' },
          { label: 'Boss', value: 'every 5th wave' },
        ],
        keys: [
          { keys: ['Click'], text: 'Pop a bot' },
          { keys: ['Space'], text: 'Pop the marked bot' },
          { keys: ['Arrows'], text: 'Mark another' },
        ],
        touch: 'Tap the bots. Two thumbs are faster than one.',
      }),
      create: (seed) => {
        state = createState(seed, fieldFor(ctx.stage.viewport, FIELD_H));
        marked = null;
        chosen = byKeys = false;
        shopAt = Infinity;
        view.begin(state);
        return state;
      },
      started: () => audio.play('powerup', { volume: 0.6 }),
      read: () => commands.take(),
      attract: autoplay,
      step,
      isOver: ({ phase }) => phase === 'down',
      overDelay: 1.5,
      layout: view.layout,
      render(prev, curr, alpha, dt) {
        state = curr;
        retarget(curr);
        view.render(prev, curr, alpha, dt);
        if (ctx.phase !== 'playing' || curr.tick < shopAt) return;
        shopAt = Infinity;
        openShop(curr);
        view.layout(curr);
      },
      targets: view.targets,
      hud(current) {
        blocked.set(current.score);
        credits.set(current.credits < 10_000 ? current.credits : short.format(current.credits));
        wave.set(current.wave);
        best.set(Math.max(ctx.best, current.score));
        integrity.name(`Core ${current.health}%`);
        const { health } = current;
        integrity.set(health / RULES.health, health <= 30 ? '#FF4757' : health <= 60 ? '#FFB020' : '#C6FE1E');
        shell.badge(current.streak >= 3 ? `Combo x${current.multiplier} \u00B7 ${current.streak}` : '');
      },
      event(event, current, live) {
        view.react(event, live);
        if (!live) return;
        switch (event.type) {
          case 'wave':
            shell.banner(
              event.boss ? `Boss wave ${event.wave}` : `Wave ${event.wave}`,
              waveName(event.wave),
              RULES.introSeconds * 1000,
            );
            audio.setIntensity(event.boss ? 1 : 0.75);
            audio.play(event.boss ? 'whoosh' : 'tick', { pitch: threat() });
            view.layout(current);
            break;
          case 'hurt':
            audio.play('clank', { pitch: threat(event.by === 'player' ? 1.05 : 0.9) });
            if (event.by === 'player') haptics.tap();
            break;
          case 'pop': {
            const { bot, by, gain, multiplier } = event;
            const from = view.middleOf(bot);
            audio.play(by === 'honeypot' ? 'glug' : 'pop', { pitch: threat(by === 'player' ? 1 : 0.85) });
            fx.text(at.copy(from).setY(from.y + 0.9), `+${gain}`, {
              color: multiplier > 1 ? '#C6FE1E' : '#FFC53D',
              size: Math.min(34, 18 + multiplier * 2 + (bot.kind === 'boss' ? 14 : 0)),
            });
            payOut(from);
            if (by === 'player') haptics.tap();
            if (bot.kind === 'tank') fx.hitStop(0.035);
            if (bot.kind === 'boss') {
              audio.play('win');
              audio.play('boom');
              fx.hitStop(0.12);
              fx.shake(0.85, 0.5);
              haptics.success();
            }
            break;
          }
          case 'combo':
            audio.play('combo', { pitch: 1 + event.multiplier * 0.05 });
            fx.text(view.overCore(), `Overkill x${event.multiplier}`, {
              color: '#C6FE1E',
              size: 26 + event.multiplier * 2,
            });
            break;
          case 'fire':
            audio.play('bolt', { volume: 0.6 });
            break;
          case 'absorb':
            audio.play('glass');
            fx.text(view.overCore(), current.shield > 0 ? `Shield ${current.shield} left` : 'Shield down', {
              color: '#8CCBFF',
            });
            break;
          case 'breach':
            audio.play('breach', { pitch: threat() });
            fx.text(view.overCore(), `-${event.damage}%`, { color: '#FF6B78', size: 32 });
            fx.flash('#FF4757', 0.2);
            haptics.fail();
            if (current.health <= 30 && current.health + event.damage > 30 && current.health > 0) {
              shell.toast('Core integrity critical', 'bad');
            } else shell.announce(`Core at ${current.health}%`);
            break;
          case 'clear':
            analytics.wave(event.wave);
            audio.play('combo', { pitch: threat() });
            audio.setIntensity(0.3);
            fx.text(view.overCore(1.8), `Wave ${event.wave} cleared +${event.bonus}`, {
              color: '#C6FE1E',
              // The whole line has to fit a 360 px phone.
              size: Math.min(32, ctx.stage.viewport.width / 14),
            });
            shell.announce(`Wave ${event.wave} cleared. ${current.credits} credits`);
            shopAt = current.tick + SHOP_DELAY;
            break;
          case 'bought':
            analytics.powerUp(event.name);
            audio.play('powerup');
            haptics.success();
            openShop(current);
            document.querySelector<HTMLElement>(`#shop [data-offer="${event.what}"]:enabled`)?.focus();
            shell.announce(`${event.name} bought. ${current.credits} credits left`);
            break;
          case 'down':
            audio.play('boom');
            audio.play('gameover', { delay: 0.25 });
            fx.hitStop(0.1);
            haptics.fail();
            break;
        }
      },
      over(run) {
        const final = structuredClone(run);
        return {
          score: run.score,
          extra: { wave: run.wave },
          again: 'Reboot system',
          menu: {
            title: 'Gateway down',
            body: '\u201CEven a Dodo can\u2019t fly through that much traffic.\u201D HTTP 503, gateway overwhelmed.',
            score: `${run.score.toLocaleString('en-US')} blocked`,
            facts: [
              { label: 'Wave reached', value: String(run.wave) },
              { label: 'All-time best', value: Math.max(ctx.best, run.score).toLocaleString('en-US') },
            ],
            actions: [{ label: 'Share result', run: () => share(final) }],
          },
        };
      },
    };
  },
});
