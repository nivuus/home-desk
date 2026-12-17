/** A Home Assistant that lives in the test: the page talks to it through the same websocket and
 *  REST paths as on the wall, and nothing ever leaves the browser context. No token, no real
 *  house, no service call reaching a device: the bench runs anywhere, CI included. */
import type { BrowserContext, WebSocketRoute } from '@playwright/test';
import type { Ecran } from '../src/screen-types';

export const ORIGIN = 'http://tablet.test';

export type EntityState = {
  entity_id: string; state: string; attributes: Record<string, unknown>;
  last_changed: string; last_updated: string;
};

export type ServiceCall = { domain: string; service: string; data: Record<string, unknown> };

/** The bundle and stylesheet built from `src/` (see `motion/bundle.ts`). */
export type Bundle = { js: string; css: string; html: string };

export class FakeHomeAssistant {
  readonly calls: ServiceCall[] = [];
  /** Paths the page asked for that this fake does not serve: a scenario reads them to tell a
   *  missing fixture from a real failure. */
  readonly unserved: string[] = [];
  private readonly states = new Map<string, EntityState>();
  private socket: WebSocketRoute | undefined;
  private eventsSubscription: number | undefined;
  /** The `subscribe_entities` subscriptions of the page, by request id, with the ids each names. */
  private readonly entitySubscriptions = new Map<number, Set<string>>();
  /** The page's `home_desk/*` subscription commands, by type, with their request id. */
  private readonly commandSubscriptions = new Map<string, number>();

  /** `now` is read from the page, whose clock the test drives: a state stamped with the wall
   *  clock of the machine would look minutes old, or in the future, to the screen. */
  constructor(private readonly screen: Ecran, private readonly now: () => Promise<number>) {}

  /** Sets a state before the page loads: served by `get_states`. */
  seed(entity: string, state: string, attributes: Record<string, unknown> = {}): void {
    const at = new Date(0).toISOString();
    this.states.set(entity, { entity_id: entity, state, attributes, last_changed: at, last_updated: at });
  }

  /** Changes a state as Home Assistant does: a `state_changed` event to a `subscribe_events`
   *  subscription, and a compressed change (`c`) to every `subscribe_entities` subscription that
   *  names the entity. */
  async push(entity: string, state: string, attributes: Record<string, unknown> = {}): Promise<void> {
    const watchers = [...this.entitySubscriptions].filter(([, ids]) => ids.has(entity)).map(([id]) => id);
    if (this.socket === undefined || (this.eventsSubscription === undefined && watchers.length === 0)) {
      throw new Error('the page is not subscribed to this entity yet');
    }
    const at = new Date(await this.now()).toISOString();
    const old = this.states.get(entity) ?? null;
    const next = { entity_id: entity, state, attributes: { ...old?.attributes, ...attributes },
                   last_changed: at, last_updated: at };
    this.states.set(entity, next);
    if (this.eventsSubscription !== undefined) {
      this.socket.send(JSON.stringify({
        id: this.eventsSubscription, type: 'event',
        event: { event_type: 'state_changed', data: { entity_id: entity, old_state: old, new_state: next } },
      }));
    }
    for (const id of watchers) {
      this.socket.send(JSON.stringify({
        id, type: 'event', event: { c: { [entity]: { '+': { s: state, a: attributes, lc: Date.parse(at) / 1000 } } } },
      }));
    }
  }

  /** Sends one event of the page's subscription command `type` (`home_desk/ambient`), as the
   *  integration does. */
  event(type: string, payload: unknown): void {
    const id = this.commandSubscriptions.get(type);
    if (this.socket === undefined || id === undefined) throw new Error(`the page is not subscribed to ${type}`);
    this.socket.send(JSON.stringify({ id, type: 'event', event: payload }));
  }

  /** A state as `subscribe_entities` compresses it (`as_compressed_state`, Home Assistant core). */
  private static compressed(e: EntityState): { s: string; a: Record<string, unknown>; lc: number } {
    return { s: e.state, a: e.attributes, lc: Date.parse(e.last_changed) / 1000 };
  }

  async attach(context: BrowserContext, bundle: Bundle): Promise<void> {
    await context.route(`${ORIGIN}/**`, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/home_desk/tablette') {
        return route.fulfill({ contentType: 'text/html', body: bundle.html });
      }
      if (url.pathname === '/local/wallpanel/wallpanel.js') {
        return route.fulfill({ contentType: 'application/javascript', body: bundle.js });
      }
      if (url.pathname === '/local/wallpanel/wallpanel.css') {
        return route.fulfill({ contentType: 'text/css', body: bundle.css });
      }
      // Weather and calendars answer empty: the bench is about motion, not about their data.
      if (url.pathname === '/api/services/weather/get_forecasts') {
        return route.fulfill({ json: { service_response: {} } });
      }
      if (url.pathname.startsWith('/api/calendars/')) return route.fulfill({ json: [] });
      this.unserved.push(url.pathname);
      return route.fulfill({ status: 404, json: {} });
    });
    await context.routeWebSocket(`${ORIGIN.replace(/^http/, 'ws')}/api/websocket`, (ws) => {
      this.socket = ws;
      ws.onMessage((raw) => this.answer(ws, JSON.parse(String(raw))));
      ws.send(JSON.stringify({ type: 'auth_required', ha_version: '2026.11.0' }));
    });
  }

  private answer(ws: WebSocketRoute, m: Record<string, unknown>): void {
    const reply = (result: unknown) => ws.send(JSON.stringify({ id: m.id, type: 'result', success: true, result }));
    const refuse = (code: string) => ws.send(JSON.stringify({
      id: m.id, type: 'result', success: false, error: { code, message: code } }));
    switch (m.type) {
      case 'auth': ws.send(JSON.stringify({ type: 'auth_ok', ha_version: '2026.11.0' })); return;
      case 'ping': ws.send(JSON.stringify({ id: m.id, type: 'pong' })); return;
      case 'get_states': reply([...this.states.values()]); return;
      case 'subscribe_events':
        if (m.event_type === 'state_changed') this.eventsSubscription = m.id as number;
        reply(null); return;
      case 'subscribe_entities': {
        const id = m.id as number;
        const ids = new Set((m.entity_ids ?? []) as string[]);
        this.entitySubscriptions.set(id, ids);
        reply(null);
        // Home Assistant's first event is the complete picture of the entities that exist.
        const added = Object.fromEntries([...this.states.values()]
          .filter((e) => ids.has(e.entity_id))
          .map((e) => [e.entity_id, FakeHomeAssistant.compressed(e)]));
        ws.send(JSON.stringify({ id, type: 'event', event: { a: added } }));
        return;
      }
      // No language saved in the user's profile: the page falls back to the instance language.
      case 'frontend/get_user_data': reply({ value: null }); return;
      case 'get_config': reply({ language: 'en' }); return;
      case 'home_desk/ecran': reply(this.screen); return;
      case 'home_desk/maison': reply({ sources: [], appareils: [] }); return;
      case 'todo/item/list': reply({ items: [] }); return;
      case 'call_service':
        this.calls.push({ domain: m.domain as string, service: m.service as string,
                          data: (m.service_data ?? {}) as Record<string, unknown> });
        reply({ context: { id: 'fake' } }); return;
      default:
        // `home_desk/abonner`, `home_desk/animations`, `home_stock/*`: a subscription that never
        // fires is an answer the app already handles; anything else is an integration not there.
        if (String(m.type).startsWith('home_desk/')) {
          this.commandSubscriptions.set(String(m.type), m.id as number);
          reply(null);
        }
        else refuse('unknown_command');
    }
  }
}
