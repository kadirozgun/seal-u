// Calls to the car (OverDrive) and the ways they can fail.

const TIMEOUT_MS = 15000;

export class CarError extends Error {
  /** @param {'address'|'code'|'offline'|'signed-out'|'server'} code */
  constructor(code, detail = '') {
    super(detail || code);
    this.code = code;
    this.detail = detail;
  }
}

export function normalizeAddress(text) {
  const typed = String(text ?? '').trim();
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^/]+:\d+(\/|$)/.test(typed) ? typed : `https://${typed}`);
  } catch {
    throw new CarError('address');
  }
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !local) || url.username || url.password) throw new CarError('address');
  return url.origin;
}

async function call(address, path, { session, body } = {}) {
  let response;
  try {
    response = await fetch(address + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(session && { Authorization: `Bearer ${session}` }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CarError('offline');
  }
  if (response.status === 401) throw new CarError('signed-out');
  if (!response.ok) throw new CarError('server', String(response.status));
  try {
    return await response.json();
  } catch {
    throw new CarError('server');
  }
}

export async function signIn(address, code) {
  const reply = await call(address, '/auth/token', { body: { token: code.trim() } });
  if (!reply.success || !reply.jwt) throw new CarError('code', reply.error);
  return reply.jwt;
}

export class Car {
  constructor({ address, session }) {
    this.address = address;
    this.session = session;
  }

  #get(path) { return call(this.address, path, { session: this.session }); }

  #post(path, body = {}) { return call(this.address, path, { session: this.session, body }); }

  /**
   * Everything the home screen shows. A part that the car cannot give is null.
   * OverDrive's own /status has all of this in one reply, but it is closed to other websites.
   */
  async read() {
    const parts = await Promise.allSettled([
      this.#get('/api/vehicle/state'), this.#get('/api/gps'), this.#get('/api/trips/range'), this.#alerts(),
    ]);
    const errors = parts.filter((part) => part.status === 'rejected').map((part) => part.reason);
    const expired = errors.find((error) => error.code === 'signed-out');
    if (expired || errors.length === parts.length) throw expired ?? errors[0];
    const [vehicle, place, range, alerts] = parts.map((part) => part.value ?? null);
    return { vehicle, place, range, alerts };
  }

  /** The car filters on one severity at a time. Its many 'info' rows would push the warnings out. */
  async #alerts() {
    const replies = await Promise.all(['warn', 'critical'].map(
      (severity) => this.#get(`/api/notifications/log?days=7&severity=${severity}&page=1&pageSize=50`)));
    return replies.flatMap((reply) => reply.notifications ?? []);
  }

  setView(view) { return this.#get(`/api/stream/view/${view}`); }

  enableStream() { return this.#post('/api/stream/enable'); }

  liveUrl() { return `${this.address.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(this.session)}`; }

  async vapidKey() { return (await this.#get('/api/notifications/categories')).vapidPublicKey; }

  subscribe(subscription) { return this.#post('/api/push/subscribe', { ...subscription, label: 'Seal U', force: true }); }

  async subscriptionIds() { return (await this.#get('/api/push/subscriptions')).subscriptions.map((s) => s.id); }

  unsubscribe(endpoint) { return this.#post('/api/push/unsubscribe', { endpoint }); }

  signOut() { return this.#post('/auth/logout'); }

  /** A link on the car's own address, or null. The path comes from an alert, so it is not trusted. */
  link(path) {
    if (typeof path !== 'string' || !path.startsWith('/')) return null;
    const url = new URL(path, this.address);
    return url.origin === this.address ? url.href : null;
  }

  /** The recording of an alert, or null. Other alerts carry links to OverDrive's control pages: skip those. */
  recording(path) {
    const href = this.link(path);
    const url = href && new URL(href);
    return url && url.pathname === '/events.html' && url.searchParams.get('file') ? href : null;
  }
}
