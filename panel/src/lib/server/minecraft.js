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

// ------------------------------------------------------------------ logg
// run-server.ps1 skickar serverns utskrift till server-output.log (läggs på, en rad per händelse).
function logFile() {
	return path.join(minecraftPaths().root, 'server-output.log');
}

export function minecraftLog(offset) {
	const file = logFile();
	if (!fs.existsSync(file)) return { ok: true, lines: [], offset: 0, reset: true, missing: true };
	const st = fs.statSync(file);
	const valid = Number.isFinite(offset) && offset >= 0 && offset <= st.size;
	const start = valid ? offset : Math.max(0, st.size - 64 * 1024);
	const len = Math.min(st.size - start, 256 * 1024);
	let text = '';
	if (len > 0) {
		const fd = fs.openSync(file, 'r');
		const buf = Buffer.alloc(len);
		fs.readSync(fd, buf, 0, len, start);
		fs.closeSync(fd);
		text = buf.toString('utf8');
	}
	if (!valid && start > 0) text = text.slice(text.indexOf('\n') + 1);
	return { ok: true, reset: !valid, offset: start + len, lines: text.split(/\r?\n/).filter((l) => l.trim()).slice(-2000) };
}

// Läser slutet av loggen (räcker gott för en körning) utan att ladda hela filen.
function tailText(bytes = 2 * 1024 * 1024) {
	const file = logFile();
	if (!fs.existsSync(file)) return '';
	const st = fs.statSync(file);
	const start = Math.max(0, st.size - bytes);
	const fd = fs.openSync(file, 'r');
	const buf = Buffer.alloc(st.size - start);
	fs.readSync(fd, buf, 0, buf.length, start);
	fs.closeSync(fd);
	return buf.toString('utf8');
}

// ------------------------------------------------------------------ spelare och behörigheter
function readPermissions() {
	try {
		const list = JSON.parse(fs.readFileSync(path.join(minecraftPaths().root, 'permissions.json'), 'utf8').replace(/^\uFEFF/, ''));
		return Array.isArray(list) ? list : [];
	} catch {
		return [];
	}
}

function writePermissions(list) {
	const file = path.join(minecraftPaths().root, 'permissions.json');
	if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
	fs.writeFileSync(file, JSON.stringify(list, null, 3), 'utf8');
}

// Spelare som är inne just nu, räknat från senaste serverstarten i loggen.
// Kända spelare (alla som någon gång anslutit enligt loggen) behövs för att kunna sätta behörighet.
function parsePlayers() {
	const text = tailText();
	const lastStart = Math.max(text.lastIndexOf('Starting Server'), 0);
	const online = new Map();
	const known = new Map();
	const re = /Player (connected|disconnected|Spawned): ([^,]+?),? xuid: (\d+)/g;
	let m;
	while ((m = re.exec(text))) {
		const [, kind, name, xuid] = m;
		known.set(xuid, name.trim());
		if (m.index < lastStart) continue;
		if (kind === 'disconnected') online.delete(xuid);
		else online.set(xuid, name.trim());
	}
	return { online, known };
}

export async function minecraftPlayers() {
	const { online: seen, known } = parsePlayers();
	// När servern är avstängd är ingen inne, oavsett vad den senaste loggen säger.
	const online = isWin && !(await processInfo()) ? new Map() : seen;
	const perms = new Map(readPermissions().map((p) => [String(p.xuid), p.permission]));
	const def = readProperties().values['default-player-permission-level'] || 'member';
	const row = (xuid, name) => ({ name, xuid, online: online.has(xuid), permission: perms.get(xuid) || def, custom: perms.has(xuid) });
	const players = [...known.entries()].map(([xuid, name]) => row(xuid, name));
	players.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
	return { ok: true, defaultPermission: def, players };
}

export async function minecraftSetPermission(xuid, permission) {
	const x = String(xuid ?? '').trim();
	if (!/^\d{5,20}$/.test(x)) throw new Error(L('Ogiltigt xuid', 'Invalid xuid'));
	if (!['visitor', 'member', 'operator'].includes(permission)) throw new Error(L('Ogiltig behörighet', 'Invalid permission'));
	const list = readPermissions().filter((p) => String(p.xuid) !== x);
	list.push({ permission, xuid: x });
	writePermissions(list);
	if (await processInfo()) {
		try {
			minecraftSendCommand('permission reload');
		} catch {
			/* gäller vid nästa start */
		}
	}
	const name = parsePlayers().known.get(x) || x;
	log('ok', L(`${name} är nu ${permission}`, `${name} is now ${permission}`));
	return { ok: true };
}

// Flera kommandon i rad (snabbknappar, startpaket). Begränsat antal per anrop.
export function minecraftSendCommands(list) {
	if (!Array.isArray(list) || !list.length) throw new Error(L('Inga kommandon', 'No commands'));
	if (list.length > 60) throw new Error(L('För många kommandon på en gång', 'Too many commands at once'));
	for (const c of list) minecraftSendCommand(c);
	return { ok: true, count: list.length };
}

// ------------------------------------------------------------------ världar
function dirSize(dir) {
	let total = 0;
	try {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const p = path.join(dir, e.name);
			if (e.isDirectory()) total += dirSize(p);
			else {
				try {
					total += fs.statSync(p).size;
				} catch {
					/* */
				}
			}
		}
	} catch {
		/* */
	}
	return total;
}

function cleanWorldName(name) {
	const n = String(name ?? '').trim();
	if (!n || n.length > 60 || /[\\/:*?"<>|]/.test(n) || n.startsWith('.')) {
		throw new Error(L('Ogiltigt världsnamn (högst 60 tecken, inga \\ / : * ? " < > |)', 'Invalid world name (max 60 characters, no \\ / : * ? " < > |)'));
	}
	return n;
}

export function minecraftWorlds() {
	const P = minecraftPaths();
	const active = readProperties().values['level-name'] || '';
	let worlds = [];
	try {
		worlds = fs
			.readdirSync(P.worlds, { withFileTypes: true })
			.filter((e) => e.isDirectory())
			.map((e) => {
				const dir = path.join(P.worlds, e.name);
				let changed = null;
				try {
					changed = fs.statSync(path.join(dir, 'level.dat')).mtime.toISOString();
				} catch {
					/* */
				}
				let label = e.name;
				try {
					label = fs.readFileSync(path.join(dir, 'levelname.txt'), 'utf8').replace(/^\uFEFF/, '').trim() || e.name;
				} catch {
					/* */
				}
				return { name: e.name, label, active: e.name === active, bytes: dirSize(dir), changed };
			});
	} catch {
		/* */
	}
	worlds.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
	return { ok: true, active, seed: readProperties().values['level-seed'] || '', worlds };
}

function setProps(pairs) {
	const { lines } = readProperties();
	const next = [...lines];
	for (const [key, val] of Object.entries(pairs)) {
		const i = next.findIndex((l) => l.startsWith(`${key}=`));
		if (i >= 0) next[i] = `${key}=${val}`;
		else next.push(`${key}=${val}`);
	}
	writeProperties(next);
}

// Byter till en befintlig värld, eller skapar en ny (create) med valfritt seed. Startar om servern om den kör.
export async function minecraftSwitchWorld({ name, create = false, seed = '' }) {
	const n = cleanWorldName(name);
	const P = minecraftPaths();
	const exists = fs.existsSync(path.join(P.worlds, n));
	if (create && exists) throw new Error(L('Det finns redan en värld med det namnet', 'A world with that name already exists'));
	if (!create && !exists) throw new Error(L('Hittar inte världen', 'World not found'));
	const s = String(seed ?? '').trim();
	if (create && s && !/^-?\d{1,20}$/.test(s)) throw new Error(L('Seed ska vara ett heltal', 'Seed must be a whole number'));
	const wasRunning = !!(await processInfo());
	if (wasRunning) await minecraftStop();
	setProps(create ? { 'level-name': n, 'level-seed': s } : { 'level-name': n });
	log('config', create ? L(`Ny Minecraft-värld: ${n}`, `New Minecraft world: ${n}`) : L(`Bytte Minecraft-värld till ${n}`, `Switched Minecraft world to ${n}`));
	if (wasRunning) {
		await new Promise((r) => setTimeout(r, 2000));
		await minecraftStart();
	}
	return { ok: true, restarted: wasRunning };
}

// ------------------------------------------------------------------ backuper
// backup-world.ps1 i serverns mapp tar backup utan att stänga servern och sparar zip-filer i backupmappen.
function backupDir() {
	const s = getSettings().minecraftBackupDir;
	if (s) return s;
	try {
		const script = fs.readFileSync(path.join(minecraftPaths().root, 'backup-world.ps1'), 'utf8');
		const m = script.match(/\$dest\s*=\s*'([^']+)'/);
		if (m) return m[1];
	} catch {
		/* */
	}
	return 'D:\\MinecraftBackups';
}

const ZIP_RE = /^(.*) (\d{4}-\d{2}-\d{2}_\d{4})\.zip$/;

export function minecraftBackups() {
	const dir = backupDir();
	let backups = [];
	try {
		backups = fs
			.readdirSync(dir, { withFileTypes: true })
			.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.zip'))
			.map((e) => {
				const st = fs.statSync(path.join(dir, e.name));
				const m = e.name.match(ZIP_RE);
				return { name: e.name, world: m ? m[1] : e.name.replace(/\.zip$/i, ''), bytes: st.size, created: st.mtime.toISOString() };
			})
			.sort((a, b) => b.created.localeCompare(a.created));
	} catch {
		/* */
	}
	const scriptOk = fs.existsSync(path.join(minecraftPaths().root, 'backup-world.ps1'));
	return { ok: true, dir, scriptOk, backups };
}

function psLong(args, timeout = 180000) {
	return new Promise((resolve, reject) => {
		execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { windowsHide: true, timeout }, (err, stdout, stderr) =>
			err ? reject(new Error((stderr || err.message).toString().trim().slice(0, 300))) : resolve(stdout)
		);
	});
}

export async function minecraftBackupNow() {
	const script = path.join(minecraftPaths().root, 'backup-world.ps1');
	if (!fs.existsSync(script)) throw new Error(L('backup-world.ps1 saknas i serverns mapp', 'backup-world.ps1 is missing in the server folder'));
	await psLong(['-File', script]);
	log('ok', L('Minecraft-backup klar', 'Minecraft backup done'));
	return { ok: true };
}

// Återställer en backup: den nuvarande världsmappen döps om (tas aldrig bort), zip-filen packas upp
// i dess ställe och servern startas om om den körde.
export async function minecraftRestore(name) {
	const dir = backupDir();
	const file = String(name ?? '');
	if (!file || file.includes('/') || file.includes('\\') || !file.toLowerCase().endsWith('.zip')) throw new Error(L('Ogiltig backup', 'Invalid backup'));
	const zip = path.join(dir, file);
	if (!fs.existsSync(zip)) throw new Error(L('Hittar inte backupen', 'Backup not found'));
	const m = file.match(ZIP_RE);
	const world = cleanWorldName(m ? m[1] : file.replace(/\.zip$/i, ''));
	const P = minecraftPaths();
	const target = path.join(P.worlds, world);
	const wasRunning = !!(await processInfo());
	if (wasRunning) await minecraftStop();
	const stampStr = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
	if (fs.existsSync(target)) fs.renameSync(target, `${target}.fore-aterstallning-${stampStr}`);
	const q = (s) => `'${s.replace(/'/g, "''")}'`;
	await psLong(['-Command', `Expand-Archive -LiteralPath ${q(zip)} -DestinationPath ${q(target)} -Force`]);
	setProps({ 'level-name': world });
	log('ok', L(`Återställde ${world} från ${file}`, `Restored ${world} from ${file}`));
	if (wasRunning) {
		await new Promise((r) => setTimeout(r, 2000));
		await minecraftStart();
	}
	return { ok: true, world, restarted: wasRunning };
}
