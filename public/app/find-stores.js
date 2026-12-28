// @ts-check
/* The search of the stores around a town: every retailer that the extension announces for the chosen way is asked, one request at a
 * time, and each one says where it is. A retailer that fails never stops the others; the visitor does, and an extension that is gone.
 * No DOM and no storage here, so it can be tested on its own. */
import { BRANDS } from './retailers.js';
import { locateStores } from './store-locator.js';
import { normalize } from './text.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./retailers.js').LocatorTarget} Target */
/** @typedef {import('./retailers.js').Channel} Channel */
/** `asking`: its site proposes several towns and none is the one typed. `stopped`: the visitor stopped before its answer.
 * @typedef {'pending' | 'running' | 'asking' | 'done' | 'failed' | 'stopped'} State */
/** Where one retailer is. `waiting`: its site waits for the visitor, in its tab. `partial`: its site did not give all its stores.
 * @typedef {{target: Target, state: State, waiting: boolean, stores: readonly Store[], partial: boolean, addresses: readonly string[], reason: string}} Line */
/** @typedef {{channel: Channel, address: string, timeout?: number,
 *   guide?: (target: Target) => import('./steps.js').Guide | undefined,
 *   ended?: (target: Target, answer: import('./stores.js').Locations | null, reason: string) => void}} Asked
 *   `guide` is asked at each request, `ended` is told what became of it. */

/** What ends the whole search: the visitor stopped it, here or in the tab of a store, or the extension is gone. */
const ENDS = ['cancelled', 'extension_stopped'];

/** The postcode and the name of a town, however they are written: « Besançon (25000) » is « 25000 besancon ». @param {string} raw */
export function townKey(raw) {
  const words = normalize(raw).replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
  const postcode = words.find(word => /^\d{5}$/.test(word)) ?? '';
  return `${postcode} ${words.filter(word => word && word !== postcode && word !== 'france').join(' ')}`.trim();
}

/** Whether two addresses name the same town with the same postcode, case and accents aside. @param {string} typed @param {string} proposed */
export function sameTown(typed, proposed) {
  const key = townKey(typed);
  return key !== '' && key === townKey(proposed);
}

/** The proposal of a site that is what the visitor typed: it needs no question. Null when there is none.
 * @param {string} typed @param {readonly string[]} addresses */
export function pickAddress(typed, addresses) {
  return addresses.find(address => sameTown(typed, address)) ?? null;
}

/** The retailers that the extension can ask for this way, in the order of the site.
 * @param {import('./extension-probe.js').ExtensionInfo} extension @param {Channel} channel @returns {Target[]} */
export function targetsFor(extension, channel) {
  return BRANDS.flatMap(({ id }) => extension.targets.filter(target => target.adapter === id && target.channel === channel));
}

/** One list for all the retailers, the nearest first; a store that gives no distance comes last. @param {readonly Store[]} stores */
export function nearestFirst(stores) {
  return [...stores].sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity) || a.name.localeCompare(b.name, 'fr') || a.key.localeCompare(b.key));
}

/**
 * @param {import('./extension-probe.js').ProbeHost} win @param {import('./extension-probe.js').ExtensionInfo} extension
 * @param {Asked} asked @param {() => void} tell Called after each change of a line.
 */
export function findStores(win, extension, { channel, address, timeout, guide, ended }, tell) {
  /** @type {Line[]} */
  let lines = targetsFor(extension, channel).map(target => ({ target, state: 'stopped', waiting: false, stores: [], partial: false, addresses: [], reason: '' }));
  /** What is still to ask, in order. `choice` is the town that the site is told to take. @type {{adapter: string, choice?: string}[]} */
  const queue = [];
  /** @type {AbortController | null} */
  let controller = null;
  let busy = false, gone = false, work = Promise.resolve();

  /** @param {string} adapter @param {Partial<Line>} change */
  const put = (adapter, change) => {
    lines = lines.map(line => (line.target.adapter === adapter ? { ...line, ...change } : line));
    tell();
  };
  /** Nothing more is asked: what waited for its turn says so. */
  const flush = () => { for (const { adapter } of queue.splice(0)) put(adapter, { state: 'stopped' }); };

  /** @param {{adapter: string, choice?: string}} job @param {AbortSignal} signal */
  const one = async ({ adapter, choice }, signal) => {
    const target = lines.find(line => line.target.adapter === adapter)?.target;
    if (!target) return;
    put(adapter, { state: 'running', waiting: false, reason: '', addresses: [] });
    const told = guide?.(target);
    /** @type {import('./steps.js').Guide | undefined} */
    const follow = told && { mode: told.mode, onStep: (step, actions) => {
      const waiting = step.state === 'waiting';
      if (lines.some(line => line.target === target && line.waiting !== waiting)) put(adapter, { waiting });
      told.onStep(step, actions);
    } };
    try {
      const answer = await locateStores(win, extension, target, address, choice, signal, timeout, follow);
      ended?.(target, answer, '');
      if (answer.kind === 'stores') { put(adapter, { state: 'done', waiting: false, stores: answer.stores, partial: answer.partial }); return; }
      // A site is told once which town it is; if it asks again, the visitor answers.
      const pick = choice === undefined ? pickAddress(address, answer.addresses) : null;
      if (pick) queue.unshift({ adapter, choice: pick });
      else if (answer.addresses.length) put(adapter, { state: 'asking', waiting: false, addresses: answer.addresses });
      else put(adapter, { state: 'failed', waiting: false, reason: 'no_location' });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'failed';
      ended?.(target, null, reason);
      put(adapter, reason === 'cancelled' ? { state: 'stopped', waiting: false } : { state: 'failed', waiting: false, reason });
      if (reason === 'extension_stopped') gone = true;
      if (ENDS.includes(reason)) flush();
    }
  };
  const pump = () => {
    if (busy) return;
    busy = true;
    work = (async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        controller = new AbortController();
        await one(job, controller.signal);
      }
      busy = false; controller = null;
      tell();
    })();
  };
  /** @param {string} adapter @param {State[]} from @param {string} [choice] */
  const ask = (adapter, from, choice) => {
    if (!lines.some(line => line.target.adapter === adapter && from.includes(line.state)) || queue.some(job => job.adapter === adapter)) return;
    gone = false;
    put(adapter, { state: 'pending', reason: '', addresses: [] });
    queue.push({ adapter, choice });
    pump();
  };

  return {
    channel, address,
    get lines() { return /** @type {readonly Line[]} */ (lines); },
    /** Whether something is being asked, or waits for its turn. */
    get busy() { return busy; },
    /** Whether the extension went away during the search. */
    get gone() { return gone; },
    /** Asks every retailer, in order. */
    start() { for (const { target } of lines) ask(target.adapter, ['stopped']); },
    /** What was received stays; the retailers not asked yet say that they were not. */
    stop() { flush(); controller?.abort(); },
    /** Asks one retailer again, after the others that wait. @param {string} adapter */
    retry(adapter) { ask(adapter, ['failed', 'stopped']); },
    /** The answer to a retailer that asked which town. @param {string} adapter @param {string} choice One of its proposals. */
    choose(adapter, choice) { if (lines.some(line => line.target.adapter === adapter && line.addresses.includes(choice))) ask(adapter, ['asking'], choice); },
    /** Resolves when nothing is asked any more. */
    settled: () => work,
  };
}
