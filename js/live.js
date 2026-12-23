// Starts, switches, pauses and stops the live view.
//
// The car shares one selected camera between all viewers and stops the stream by itself
// 30 seconds after the last viewer leaves. So this app only closes its own connection.

const RETRY_MS = [500, 1000, 2000, 3000, 4000];

export class LiveView {
  #turn = 0;
  #queue = Promise.resolve();
  #player = null;
  #timer = null;
  #paused = false;

  constructor({ car, canvas, Player, onState, wait = (ms) => new Promise((r) => setTimeout(r, ms)), patience = 20000 }) {
    Object.assign(this, { car, canvas, Player, onState, wait, patience });
    this.view = null;
  }

  show(view) {
    const turn = ++this.#turn;
    this.view = view;
    this.#paused = false;
    this.#report('starting');
    // One change at a time: a request that has left cannot be recalled, so the next one waits for it.
    this.#queue = this.#queue.then(() => this.#start(view, turn));
    return this.#queue;
  }

  stop() {
    this.#turn++;
    this.view = null;
    this.#paused = false;
    this.#closePlayer();
    this.#report('off');
  }

  pause() {
    if (this.view === null) return;
    this.#turn++;
    this.#paused = true;
    this.#closePlayer();
  }

  async resume() {
    if (this.#paused) await this.show(this.view);
  }

  async #start(view, turn) {
    const current = () => turn === this.#turn;
    if (!current()) return;
    if (!this.Player.isSupported()) return this.#fail('unsupported');
    try {
      if (!await this.#settle(() => this.car.setView(view), current)) return;
      if (this.#player) return this.#awaitPicture();
      if (!await this.#settle(() => this.car.enableStream(), current)) return;
    } catch (error) {
      if (current()) this.#fail(error.code ?? 'camera');
      return;
    }
    this.#openPlayer();
  }

  /** Repeat a request while the car is still opening its cameras. False: a newer request took over. */
  async #settle(request, current) {
    for (const delay of [...RETRY_MS, null]) {
      const reply = await request();
      if (!current()) return false;
      if (reply.success) return true;
      if (!reply.starting || delay === null) break;
      await this.wait(delay);
      if (!current()) return false;
    }
    throw new Error('The camera did not start');
  }

  #openPlayer() {
    const player = new this.Player(this.canvas, this.car.liveUrl());
    this.#player = player;
    player.onFrame = () => {
      clearTimeout(this.#timer);
      this.#timer = null;
      if (this.state !== 'live') this.#report('live');
    };
    player.onDisconnected = () => {
      this.#report('starting');
      this.#awaitPicture();
    };
    player.onError = () => this.#fail('unsupported');
    this.#awaitPicture();
    player.start();
  }

  #awaitPicture() {
    this.#timer ??= setTimeout(() => this.#fail('camera'), this.patience);
  }

  #closePlayer() {
    clearTimeout(this.#timer);
    this.#timer = null;
    const player = this.#player;
    this.#player = null;
    if (!player) return;
    player.onFrame = player.onDisconnected = player.onError = null;
    player.stop();
  }

  #fail(error) {
    this.#turn++;
    this.view = null; // only a tap starts it again, not a return to the app
    this.#closePlayer();
    this.#report('error', error);
  }

  #report(name, error) {
    this.state = name;
    this.onState({ name, view: this.view, ...(error && { error }) });
  }
}
