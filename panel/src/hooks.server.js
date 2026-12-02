import { startMonitor } from '$lib/server/server.js';
import { getSettings, readGslt } from '$lib/server/settings.js';
import { log } from '$lib/server/events.js';
import { syncPluginLanguage } from '$lib/server/game.js';
import { startPalworldMonitor } from '$lib/server/palworld.js';

getSettings();
readGslt(); // sparar en egen kopia av GSLT-token direkt
startMonitor();
startPalworldMonitor(); // Palworld: vakthund, schemalagda omstarter, backup
log('ok', getSettings().lang === 'sv' ? 'Panelen startade' : 'Panel started');
// Pluginens språk följer panelens. Kollas även med jämna mellanrum, eftersom pluginen skapar
// sina config-filer först när servern startat första gången.
const sync = () => syncPluginLanguage().catch(() => {});
setTimeout(sync, 3000);
setInterval(sync, 60 * 1000);

export async function handle({ event, resolve }) {
	// Panelen ska bara nås från den egna datorn.
	// Host-headern skickas av klienten och kan förfalskas, så vi kontrollerar också
	// den faktiska avsändaradressen på anslutningen (adapter-node utan ADDRESS_HEADER).
	const host = event.request.headers.get('host') || '';
	if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) || !isLoopback(clientAddress(event))) {
		return new Response('Local access only / Endast lokal åtkomst', { status: 403 });
	}
	return resolve(event);
}

function clientAddress(event) {
	try {
		return event.getClientAddress();
	} catch {
		return '';
	}
}

// Godkänner bara loopback: 127.0.0.0/8, ::1 och IPv4 mappad i IPv6 (::ffff:127.x.x.x).
function isLoopback(address) {
	const a = String(address || '').toLowerCase();
	if (a === '::1') return true;
	const v4 = a.startsWith('::ffff:') ? a.slice(7) : a;
	return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4);
}
