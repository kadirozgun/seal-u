// iPhone notifications. The car sends them itself, so this only gives the car the phone's push address.

export function pushSupport(win = window) {
  if ('PushManager' in win && 'Notification' in win && 'serviceWorker' in win.navigator) {
    return win.Notification.permission === 'denied' ? 'blocked' : 'ready';
  }
  return /iPhone|iPad/.test(win.navigator.userAgent) && !win.navigator.standalone ? 'add-to-home' : 'unsupported';
}

const registration = () => navigator.serviceWorker.register('sw.js');

/** The car's name for a push address: OverDrive's SubscriptionStore.idForEndpoint. */
export async function pushId(endpoint) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return btoa(String.fromCharCode(...new Uint8Array(hash, 0, 12))).replaceAll('+', '-').replaceAll('/', '_');
}

/** On only when this phone has a push address and this car knows it. */
export async function alertsAreOn(car) {
  if (pushSupport() !== 'ready' || Notification.permission !== 'granted') return false;
  const subscription = await (await registration()).pushManager.getSubscription();
  return Boolean(subscription) && (await car.subscriptionIds()).includes(await pushId(subscription.endpoint));
}

/** Call this from a tap: the iPhone only asks for permission then. False: permission was refused. */
export async function turnAlertsOn(car) {
  if (await Notification.requestPermission() !== 'granted') return false;
  await turnAlertsOff(car);
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await car.vapidKey() });
  try {
    await car.subscribe(subscription.toJSON());
  } catch (error) {
    await subscription.unsubscribe(); // the car does not know this phone, so do not look switched on
    throw error;
  }
  return true;
}

export async function turnAlertsOff(car) {
  if (pushSupport() !== 'ready') return;
  await registration();
  const old = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!old) return;
  await car.unsubscribe(old.endpoint).catch(() => {}); // the car also drops a dead address by itself
  await old.unsubscribe();
}
