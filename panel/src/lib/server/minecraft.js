// Minecraft Bedrock – dedikerad server som "annat spel" i panelen.
// Servern körs via start-server.bat (omstart vid krasch) och run-server.ps1, som skickar
// rader i commands.txt till serverkonsolen. Panelen startar/stoppar, redigerar
// server.properties, hanterar vitlistan och skickar konsolkommandon.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { getSettings, L } from './settings.js';
import { log } from './events.js';

const isWin = process.platform === 'win32';
const EXE = 'bedrock_server.exe';

export function minecraftPaths() {
	const root = getSettings().minecraftRoot || 'C:\\GameServers\\MinecraftBedrock';
	return {
		root,
		exe: path.join(root, EXE),
		properties: path.join(root, 'server.properties'),
		allowlist: path.join(root, 'allowlist.json'),
		commands: path.join(root, 'commands.txt'),
		launcher: path.join(root, 'start-hidden.vbs'),
		worlds: path.join(root, 'worlds')
	};
}

// Fält som går att ändra från panelen. type: text | number | bool | select
export const MINECRAFT_FIELDS = [
	{ key: 'server-name', sv: 'Servernamn', en: 'Server name', type: 'text' },
	{ key: 'gamemode', sv: 'Spelläge', en: 'Game mode', type: 'select', options: ['survival', 'creative', 'adventure'] },
	{ key: 'difficulty', sv: 'Svårighetsgrad', en: 'Difficulty', type: 'select', options: ['peaceful', 'easy', 'normal', 'hard'] },
	{ key: 'max-players', sv: 'Max spelare', en: 'Max players', type: 'number', min: 1, max: 30 },
	{ key: 'view-distance', sv: 'Siktavstånd (chunks)', en: 'View distance (chunks)', type: 'number', min: 5, max: 64 },
	{ key: 'player-idle-timeout', sv: 'Kicka inaktiva efter (minuter, 0 = aldrig)', en: 'Kick idle players after (minutes, 0 = never)', type: 'number', min: 0, max: 600 },
	{ key: 'default-player-permission-level', sv: 'Behörighet för nya spelare', en: 'Permission for new players', type: 'select', options: ['visitor', 'member', 'operator'] },
	{ key: 'allow-list', sv: 'Bara spelare på vitlistan', en: 'Allow-listed players only', type: 'bool' },
	{ key: 'allow-cheats', sv: 'Tillåt fusk (stänger av prestationer i världen)', en: 'Allow cheats (disables achievements in the world)', type: 'bool' },
	{ key: 'force-gamemode', sv: 'Tvinga spelläget för alla', en: 'Force game mode for everyone', type: 'bool' },
	{ key: 'texturepack-required', sv: 'Kräv serverns texturpaket', en: 'Require server texture pack', type: 'bool' }
];

function readProperties() {
	const { properties } = minecraftPaths();
	const lines = fs.existsSync(properties) ? fs.readFileSync(properties, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/) : [];
	const values = {};
	for (const line of lines) {
		const m = line.match(/^([A-Za-z0-9-]+)=(.*)$/);
		if (m && values[m[1]] === undefined) values[m[1]] = m[2].trim();
	}
	return { lines, values };
}

function writeProperties(lines) {
	const { properties } = minecraftPaths();
	if (fs.existsSync(properties)) fs.copyFileSync(properties, `${properties}.bak`);
	const out = [...lines];
	while (out.length && out[out.length - 1].trim() === '') out.pop();
	fs.writeFileSync(properties, out.join('\r\n') + '\r\n', 'utf8');
}

function ps(script) {
	return new Promise((resolve) => {
		execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, timeout: 15000 }, (err, stdout) =>
			resolve(err ? null : stdout)
		);
	});
}

async function processInfo() {
	if (!isWin) return null;
	const out = await ps(
		`$p = Get-CimInstance Win32_Process -Filter "Name='${EXE}'" | Select-Object -First 1;` +
			`if ($p) { [pscustomobject]@{ pid=$p.ProcessId; created=$p.CreationDate.ToString('o'); ws=$p.WorkingSetSize } | ConvertTo-Json -Compress }`
	);
	if (!out || !out.trim()) return null;
	try {
		return JSON.parse(out.trim());
	} catch {
		return null;
	}
}

function lanIp() {
	for (const list of Object.values(os.networkInterfaces())) {
		for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254')) return a.address;
	}
	return '127.0.0.1';
}

// Gamertags är 1–16 tecken: bokstäver, siffror och mellanslag (inte först eller sist).
function cleanName(name) {
	const n = String(name ?? '').trim();
	if (!/^[A-Za-z0-9][A-Za-z0-9 ]{0,14}[A-Za-z0-9]$|^[A-Za-z0-9]$/.test(n)) {
		throw new Error(L('Ogiltigt gamertag (1–16 tecken, bokstäver, siffror och mellanslag)', 'Invalid gamertag (1–16 characters, letters, digits and spaces)'));
	}
	return n;
}

function readAllowlist() {
	const { allowlist } = minecraftPaths();
	try {
		const list = JSON.parse(fs.readFileSync(allowlist, 'utf8').replace(/^\uFEFF/, ''));
		return Array.isArray(list) ? list : [];
	} catch {
		return [];
	}
}

function writeAllowlist(list) {
	const { allowlist } = minecraftPaths();
	fs.writeFileSync(allowlist, JSON.stringify(list, null, 2), 'utf8');
}

// Skickar en rad till serverkonsolen via commands.txt (run-server.ps1 läser filen varje sekund).
export function minecraftSendCommand(command) {
	const cmd = String(command ?? '').replace(/^\//, '').replace(/[\r\n]+/g, ' ').trim();
	if (!cmd) throw new Error(L('Skriv ett kommando', 'Enter a command'));
	if (cmd.length > 400) throw new Error(L('Kommandot är för långt', 'The command is too long'));
	const { commands, root } = minecraftPaths();
	if (!fs.existsSync(path.join(root, 'run-server.ps1'))) {
		throw new Error(L('Konsolkommandon kräver run-server.ps1 i serverns mapp.', 'Console commands need run-server.ps1 in the server folder.'));
	}
	fs.appendFileSync(commands, cmd + '\r\n', 'utf8');
	log('server', L(`Minecraft-kommando: ${cmd}`, `Minecraft command: ${cmd}`));
	return { ok: true };
}

export async function minecraftStatus() {
	const P = minecraftPaths();
	const installed = fs.existsSync(P.exe);
	const { values } = readProperties();
	const proc = installed ? await processInfo() : null;
	const config = {};
	for (const f of MINECRAFT_FIELDS) config[f.key] = values[f.key] ?? '';
	let worlds = [];
	try {
		worlds = fs.readdirSync(P.worlds, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
	} catch {
		/* */
	}
	const port = values['server-port'] || '19132';
	return {
		ok: true,
		installed,
		root: P.root,
		running: !!proc,
		pid: proc?.pid ?? null,
		startedAt: proc?.created ?? null,
		memBytes: proc?.ws ?? 0,
		port,
		transport: values.transport || 'nethernet',
		level: values['level-name'] || '',
		worlds,
		address: `${lanIp()}:${port}`,
		commandsEnabled: fs.existsSync(path.join(P.root, 'run-server.ps1')),
		allowlist: readAllowlist().map((e) => e.name).filter(Boolean),
		fields: MINECRAFT_FIELDS.map((f) => ({ ...f, label: L(f.sv, f.en) })),
		config
	};
}

export async function minecraftStart() {
	const P = minecraftPaths();
	if (!fs.existsSync(P.exe)) throw new Error(L(`Hittar inte ${P.exe} – installera servern först.`, `Cannot find ${P.exe} – install the server first.`));
	if (await processInfo()) throw new Error(L('Minecraft-servern körs redan.', 'The Minecraft server is already running.'));
	if (!fs.existsSync(P.launcher)) throw new Error(L(`Hittar inte ${P.launcher}`, `Cannot find ${P.launcher}`));
	const child = spawn('wscript.exe', [P.launcher], { detached: true, stdio: 'ignore', windowsHide: true });
	child.unref();
	log('server', L('Startar Minecraft-servern…', 'Starting the Minecraft server…'));
	return { ok: true };
}

export async function minecraftStop() {
	// Avslutar först omstartsslingan (start-server.bat och run-server.ps1), annars startar servern igen.
	// "stop" skickas först så att världen sparas, sedan stängs det som ligger kvar.
	const proc = await processInfo();
	if (proc) {
		try {
			minecraftSendCommand('stop');
		} catch {
			/* utan run-server.ps1 går det inte att stoppa snyggt */
		}
	}
	await ps(
		`Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'cmd.exe' -and $_.CommandLine -like '*start-server.bat*') -or ($_.Name -eq 'powershell.exe' -and $_.CommandLine -like '*run-server.ps1*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
	);
	if (proc) {
		for (let i = 0; i < 15; i++) {
			if (!(await processInfo())) break;
			await new Promise((r) => setTimeout(r, 1000));
		}
		await ps(`Stop-Process -Name bedrock_server -Force -ErrorAction SilentlyContinue`);
	}
	log('ok', L('Minecraft-servern är stoppad', 'The Minecraft server stopped'));
	return { ok: true };
}

export async function minecraftRestart() {
	await minecraftStop();
	await new Promise((r) => setTimeout(r, 2000));
	return minecraftStart();
}

export function minecraftSaveConfig(data) {
	const { lines, values } = readProperties();
	const next = [...lines];
	const set = (key, val) => {
		const i = next.findIndex((l) => l.startsWith(`${key}=`));
		if (i >= 0) next[i] = `${key}=${val}`;
		else next.push(`${key}=${val}`);
	};
	for (const f of MINECRAFT_FIELDS) {
		if (data[f.key] === undefined) continue;
		let v = data[f.key];
		if ((f.type === 'select' || f.type === 'number') && (v === '' || v === null)) continue;
		if (f.type === 'bool') v = v === true || v === 'true' ? 'true' : 'false';
		else if (f.type === 'number') {
			const n = Math.round(Number(v));
			if (!Number.isFinite(n) || n < f.min || n > f.max) throw new Error(L(`${f.sv}: ${f.min}–${f.max}`, `${f.en}: ${f.min}–${f.max}`));
			v = String(n);
		} else if (f.type === 'select') {
			if (!f.options.includes(String(v))) throw new Error(L(`Ogiltigt värde för ${f.sv}`, `Invalid value for ${f.en}`));
		} else v = String(v).replace(/[\r\n;=]/g, ' ').trim().slice(0, 64);
		if (values[f.key] !== v) set(f.key, v);
	}
	writeProperties(next);
	log('config', L('Sparade inställningar för Minecraft', 'Saved settings for Minecraft'));
	return { ok: true };
}

export async function minecraftAllowlistAdd(name) {
	const n = cleanName(name);
	const list = readAllowlist();
	if (!list.some((e) => String(e.name).toLowerCase() === n.toLowerCase())) {
		list.push({ ignoresPlayerLimit: false, name: n });
		writeAllowlist(list);
	}
	if (await processInfo()) {
		try {
			minecraftSendCommand('allowlist reload');
		} catch {
			/* gäller vid nästa start */
		}
	}
	log('ok', L(`${n} lades till på vitlistan`, `${n} was added to the allow list`));
	return { ok: true };
}

export async function minecraftAllowlistRemove(name) {
	const n = String(name ?? '').trim().toLowerCase();
	writeAllowlist(readAllowlist().filter((e) => String(e.name).toLowerCase() !== n));
	if (await processInfo()) {
		try {
			minecraftSendCommand('allowlist reload');
		} catch {
			/* gäller vid nästa start */
		}
	}
	log('ok', L(`${name} togs bort från vitlistan`, `${name} was removed from the allow list`));
	return { ok: true };
}
