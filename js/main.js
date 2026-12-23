import { Car, normalizeAddress, signIn } from './car.js';
import { describeCar, formatTime, pickAlerts } from './format.js';
import { LiveView } from './live.js';
import { alertsAreOn, pushSupport, turnAlertsOff, turnAlertsOn } from './alerts.js';

const REFRESH_MS = 30000;
const STORE = 'seal-u';
const $ = (id) => document.getElementById(id);

const TEXT = {
  address: 'Adres https:// ile başlamalı. OverDrive’daki adresi olduğu gibi yapıştırın.',
  code: 'Erişim kodu kabul edilmedi.',
  offline: 'Araca ulaşılamıyor. Aracın internete bağlı, telefonunuzda Tailscale’in açık olduğunu kontrol edin.',
  'signed-out': 'Oturumunuzun süresi doldu. Erişim kodunu yeniden girin.',
  server: 'Araç beklenmeyen bir yanıt verdi. Biraz sonra yeniden deneyin.',
};
const LIVE_TEXT = {
  ...TEXT,
  camera: 'Kameradan görüntü gelmedi. Biraz sonra yeniden deneyin.',
  unsupported: 'Bu telefon canlı görüntüyü açamıyor. iPhone’unuzu güncelleyip yeniden deneyin.',
};
const PUSH_TEXT = {
  ready: 'Araç bir şey fark edince telefonunuza bildirim gelsin.',
  'add-to-home': 'Bildirim almak için Safari’de Paylaş’a, sonra Ana Ekrana Ekle’ye dokunun. Uygulamayı ana ekrandan açın.',
  blocked: 'Bildirimler kapalı. iPhone ayarlarında Bildirimler bölümünden Seal U için izin verin.',
  unsupported: 'Bu tarayıcı bildirimleri desteklemiyor.',
};

let car = null;
let live = null;
let view = 0;
let openedAlert = new URLSearchParams(location.search).get('alert');

const read = () => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; } };
const save = (data) => localStorage.setItem(STORE, JSON.stringify(data));
const show = (element, text) => { element.textContent = text ?? ''; element.hidden = !text; };
const link = (element, href) => { element.hidden = !href; if (href) element.href = href; else element.removeAttribute('href'); };

function showSignIn(message) {
  live?.stop();
  car = live = null;
  $('address').value = read().address ?? '';
  $('code').value = '';
  show($('signin-error'), message);
  $('home').hidden = true;
  $('signin').hidden = false;
}

function showHome({ address, session }) {
  car = new Car({ address, session });
  live = new LiveView({ car, canvas: $('picture'), Player: window.SotaPlayer, onState: drawLive });
  $('signin').hidden = true;
  $('home').hidden = false;
  drawCar({});
  $('state').textContent = 'Bağlanıyor…';
  $('alerts').replaceChildren();
  $('updated').textContent = '';
  show($('problem'));
  drawLive({ name: 'off' });
  link($('recordings'), car.link('/events.html'));
  drawOpenedAlert();
  drawPush();
  refresh();
}

function signedOut() {
  save({ address: read().address });
  showSignIn(TEXT['signed-out']);
}

$('signin-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('signin-button');
  button.disabled = true;
  show($('signin-error'));
  try {
    const address = normalizeAddress($('address').value);
    const session = await signIn(address, $('code').value);
    save({ address, session });
    showHome({ address, session });
  } catch (error) {
    const detail = error.code === 'code' && error.detail ? ` (${error.detail})` : '';
    show($('signin-error'), (TEXT[error.code] ?? TEXT.server) + detail);
  } finally {
    button.disabled = false;
  }
});

async function refresh() {
  const asked = car;
  if (!asked) return;
  try {
    const data = await asked.read();
    if (asked !== car) return;
    drawCar(data);
    drawAlerts(data.alerts);
    show($('problem'));
    $('updated').textContent = `Son güncelleme ${formatTime(Date.now())}`;
  } catch (error) {
    if (asked !== car) return;
    if (error.code === 'signed-out') signedOut();
    else show($('problem'), TEXT[error.code] ?? TEXT.server);
  }
}

function drawCar(data) {
  const now = describeCar(data);
  $('state').textContent = [now.state, now.lock].filter(Boolean).join(' · ');
  $('battery').textContent = now.battery;
  $('fuel').textContent = now.fuel;
  $('range').textContent = now.range;
  show($('range-detail'), now.rangeDetail);
  link($('map'), now.mapUrl);
}

function drawAlerts(rows) {
  if (!rows) return show($('alerts-empty'), 'Uyarılar alınamadı.');
  const alerts = pickAlerts(rows);
  show($('alerts-empty'), alerts.length ? '' : 'Son 7 günde uyarı yok.');
  $('alerts').replaceChildren(...alerts.map((alert) => {
    const href = car.recording(alert.url);
    const box = document.createElement(href ? 'a' : 'div');
    if (href) Object.assign(box, { href, target: '_blank', rel: 'noopener' });
    const line = document.createElement('div');
    line.className = 'line';
    const title = document.createElement('span');
    title.textContent = alert.title;
    const time = document.createElement('time');
    time.textContent = formatTime(alert.ts);
    line.append(title, time);
    const body = document.createElement('p');
    body.textContent = alert.body ?? '';
    box.append(line, body);
    const item = document.createElement('li');
    item.append(box);
    return item;
  }));
}

function drawLive({ name, error }) {
  if (error === 'signed-out') return signedOut();
  $('cover').hidden = name === 'live';
  $('live-start').hidden = name === 'starting';
  $('live-start').textContent = name === 'error' ? 'Yeniden dene' : 'Canlı kamerayı aç';
  $('live-text').textContent = { starting: 'Kamera açılıyor…', error: LIVE_TEXT[error] ?? LIVE_TEXT.camera }[name] ?? '';
  $('live-stop').hidden = name !== 'live' && name !== 'starting';
  for (const button of $('views').children) button.setAttribute('aria-pressed', String(Number(button.dataset.view) === view));
}

$('live-start').addEventListener('click', () => live.show(view));
$('live-stop').addEventListener('click', () => live.stop());
$('views').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  view = Number(button.dataset.view);
  live.show(view);
});

async function drawPush() {
  const asked = car;
  const support = pushSupport();
  const on = await alertsAreOn(asked).catch(() => false);
  if (asked !== car) return;
  $('push').hidden = on;
  $('push-text').textContent = PUSH_TEXT[support];
  $('push-on').hidden = support !== 'ready';
}

$('push-on').addEventListener('click', async () => {
  const asked = car;
  $('push-on').disabled = true;
  try {
    await turnAlertsOn(asked);
    await drawPush();
  } catch (error) {
    if (asked !== car) return;
    if (error.code === 'signed-out') signedOut();
    else $('push-text').textContent = 'Bildirimler açılamadı. Biraz sonra yeniden deneyin.';
  } finally {
    $('push-on').disabled = false;
  }
});

function drawOpenedAlert() {
  link($('opened'), openedAlert && car ? car.recording(openedAlert) : null);
}
$('opened').addEventListener('click', () => { openedAlert = null; setTimeout(drawOpenedAlert); });
navigator.serviceWorker?.addEventListener('message', (event) => {
  openedAlert = event.data?.alert;
  drawOpenedAlert();
  refresh();
});
if (openedAlert) history.replaceState(null, '', './');

$('refresh').addEventListener('click', refresh);
$('signout').addEventListener('click', async () => {
  const leaving = car;
  showSignIn();
  save({ address: leaving.address });
  await turnAlertsOff(leaving).catch(() => {});
  await leaving.signOut().catch(() => {});
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return live?.pause();
  live?.resume();
  refresh();
});
setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);

const saved = read();
if (saved.address && saved.session) showHome(saved);
else showSignIn();
