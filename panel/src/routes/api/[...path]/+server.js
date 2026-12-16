import { json } from '@sveltejs/kit';
import { getState, startServer, stopServer, restartServer, applyMode } from '$lib/server/server.js';
import { rcon } from '$lib/server/rcon.js';
import { bridgeAlive, exec, send } from '$lib/server/bridge.js';
import { readConsole } from '$lib/server/logs.js';
import { getEvents } from '$lib/server/events.js';
import { checkForUpdate, getJob, runUpdate, installedVersion } from '$lib/server/update.js';
import { getSettings, updateSettings, readRconPassword, paths, saveGslt, maskedGslt, saveMode, deleteMode, resetMode, BUILTIN_MODES, L } from '$lib/server/settings.js';
import {
	liveStatus, playerAction, pluginList, pluginAction, rankings,
	EDITABLE, titleOf, readPluginConfig, writePluginConfig, mapCycle, changeMap,
	setChatPrefix, syncPluginLanguage, setupCheck, readZombieConfig, writeZombieConfig
} from '$lib/server/game.js';

import {
	palStatus, palStart, palStop, palKill, palRestart, palSave, palAnnounce, palPlayer,
	palSettings, palSaveSettings, palRawIni, palSaveRawIni, palResetSetting,
	palBackups, palBackup, palRestore, palDeleteBackup, palMods, palToggleMod, palLog,
	palCheckUpdate, palUpdate, palUpdateJob, palSavePanelCfg, palTestWebhook,
	palGiveInfo, palGive, palEnableRcon, palInstallPalDefender
} from '$lib/server/palworld.js';
import { forestStatus, forestStart, forestStop, forestRestart, forestSaveConfig } from '$lib/server/forest.js';
import {
	minecraftStatus,
	minecraftStart,
	minecraftStop,
	minecraftRestart,
	minecraftSaveConfig,
	minecraftSendCommand,
	minecraftAllowlistAdd,
	minecraftAllowlistRemove,
	minecraftLog,
	minecraftPlayers,
	minecraftSetPermission,
	minecraftSendCommands,
	minecraftWorlds,
	minecraftSwitchWorld,
	minecraftBackups,
	minecraftBackupNow,
	minecraftRestore
} from '$lib/server/minecraft.js';
import fs from 'node:fs';

const fail = (e, status = 400) => json({ ok: false, error: e?.message || String(e) }, { status });

export async function GET({ params, url }) {
	try {
		switch (params.path) {
			case 'state':
				return json({ ok: true, ...getState(), bridge: bridgeAlive(), version: installedVersion(), lang: getSettings().lang, setup: setupCheck(), cs2Installed: fs.existsSync(paths().exe) });
			case 'live':
				return json(await liveStatus());
			case 'forest':
				return json(await forestStatus());
			case 'minecraft':
				return json(await minecraftStatus());
			case 'minecraft/log':
				return json(minecraftLog(Number(url.searchParams.get('offset') ?? -1)));
			case 'minecraft/players':
				return json(await minecraftPlayers());
			case 'minecraft/worlds':
				return json(minecraftWorlds());
			case 'minecraft/backups':
				return json(minecraftBackups());
			case 'palworld':
				return json(await palStatus());
			case 'palworld/settings':
				return json({ ok: true, ...palSettings() });
			case 'palworld/ini':
				return json(palRawIni());
			case 'palworld/backups':
				return json(palBackups());
			case 'palworld/mods':
				return json(palMods());
			case 'palworld/give':
				return json(palGiveInfo());
			case 'palworld/log':
				return json(palLog(url.searchParams.get('source'), Number(url.searchParams.get('offset') ?? -1)));
			case 'palworld/update/check':
				return json({ ok: true, ...(await palCheckUpdate(url.searchParams.get('force') === '1')) });
			case 'palworld/update/job':
				return json(palUpdateJob());
			case 'console':
				return json(readConsole(url.searchParams.get('source') || 'server', url.searchParams.get('file'), Number(url.searchParams.get('offset') ?? -1)));
			case 'events':
				return json(getEvents(Number(url.searchParams.get('since') || 0)));
			case 'update/check':
				return json(await checkForUpdate(url.searchParams.get('force') === '1'));
			case 'update/job':
				return json(getJob());
			case 'plugins':
				return json(await pluginList());
			case 'rankings':
				return json(rankings());
			case 'maps':
				return json(mapCycle());
			case 'config': {
				const out = {};
				for (const name of Object.keys(EDITABLE)) out[name] = { title: titleOf(name), values: readPluginConfig(name) };
				return json(out);
			}
			case 'settings': {
				const s = getSettings();
				return json({
					serverRoot: s.serverRoot, steamcmd: s.steamcmd, mariadbBat: s.mariadbBat, port: s.port, defaultMode: s.defaultMode, lang: s.lang,
					gslt: maskedGslt(),
					checks: { gslt: !!maskedGslt(), rcon: !!readRconPassword(), dataDir: paths().dataDir },
					setup: setupCheck()
				});
			}
			case 'zombie':
				return json(readZombieConfig());
			case 'modes': {
				const s = getSettings();
				return json({ modes: s.modes, builtin: BUILTIN_MODES });
			}
			default:
				return fail(L('Okänd endpoint', 'Unknown endpoint'), 404);
		}
	} catch (e) {
		return fail(e, 500);
	}
}

export async function POST({ params, request }) {
	let body = {};
	try { body = await request.json(); } catch { /* tom body */ }
	try {
		switch (params.path) {
			case 'palworld/start':
				return json(await palStart());
			case 'palworld/stop':
				return json(await palStop(body));
			case 'palworld/kill':
				return json(await palKill());
			case 'palworld/restart':
				return json(await palRestart(body));
			case 'palworld/save':
				return json(await palSave());
			case 'palworld/announce':
				return json(await palAnnounce(body.message));
			case 'palworld/player':
				return json(await palPlayer(body));
			case 'palworld/settings':
				return json(palSaveSettings(body.values || {}));
			case 'palworld/settings/reset':
				return json(palResetSetting(body.key));
			case 'palworld/ini':
				return json(palSaveRawIni(body.text));
			case 'palworld/backup':
				return json(await palBackup(body.label));
			case 'palworld/backup/restore':
				return json(await palRestore(body.name));
			case 'palworld/backup/delete':
				return json(palDeleteBackup(body.name));
			case 'palworld/mods':
				return json(palToggleMod(body));
			case 'palworld/give':
				return json(await palGive(body));
			case 'palworld/give/rcon':
				return json(palEnableRcon());
			case 'palworld/give/install':
				return json(await palInstallPalDefender());
			case 'palworld/update':
				return json(await palUpdate({ validate: !!body.validate }));
			case 'palworld/panel':
				return json(palSavePanelCfg(body));
			case 'palworld/webhook/test':
				return json(await palTestWebhook());
			case 'forest/start':
				return json(await forestStart());
			case 'forest/stop':
				return json(await forestStop());
			case 'forest/restart':
				return json(await forestRestart());
			case 'forest/config':
				return json(forestSaveConfig(body.values || {}));
			case 'minecraft/start':
				return json(await minecraftStart());
			case 'minecraft/stop':
				return json(await minecraftStop());
			case 'minecraft/restart':
				return json(await minecraftRestart());
			case 'minecraft/config':
				return json(minecraftSaveConfig(body.values || {}));
			case 'minecraft/command':
				return json(minecraftSendCommand(body.command));
			case 'minecraft/allowlist/add':
				return json(await minecraftAllowlistAdd(body.name));
			case 'minecraft/allowlist/remove':
				return json(await minecraftAllowlistRemove(body.name));
			case 'minecraft/commands':
				return json(minecraftSendCommands(body.commands));
			case 'minecraft/permission':
				return json(await minecraftSetPermission(body.xuid, body.permission));
			case 'minecraft/world':
				return json(await minecraftSwitchWorld(body));
			case 'minecraft/backup':
				return json(await minecraftBackupNow());
			case 'minecraft/backup/restore':
				return json(await minecraftRestore(body.name));
			case 'start':
				startServer(body.mode, body.map).catch(() => {});
				return json({ ok: true });
			case 'stop':
				await stopServer();
				return json({ ok: true });
			case 'restart':
				restartServer(body.mode, body.map).catch(() => {});
				return json({ ok: true });
			case 'mode':
				return json({ ok: true, changes: applyMode(body.mode) });
			case 'rcon': {
				const cmd = String(body.command || '').trim();
				if (!cmd) return fail(L('Tomt kommando', 'Empty command'));
				// Via bryggan om den är igång, annars RCON som reserv (kan få CS2 att hacka).
				if (bridgeAlive()) return json({ ok: true, output: await exec(cmd), via: 'bridge' });
				return json({ ok: true, output: await rcon(cmd, 5000), via: 'rcon' });
			}
			case 'say': {
				const msg = String(body.message || '').replace(/["\r\n;]/g, '').slice(0, 200);
				await send({ type: 'say', arg: msg, command: String(readPluginConfig('GamlaSkolanLage').Prefix || '') });
				return json({ ok: true });
			}
			case 'player':
				return json({ ok: true, output: await playerAction(body.action, body.slot, body) });
			case 'plugin':
				return json({ ok: true, output: await pluginAction(body.action, body.name) });
			case 'map':
				return json({ ok: true, output: await changeMap(body.map) });
			case 'update':
				await runUpdate({ validate: !!body.validate });
				return json({ ok: true });
			case 'config':
				return json({ ok: true, ...(await writePluginConfig(body.name, body.values || {})) });
			case 'settings': {
				const before = getSettings().lang;
				const next = updateSettings(body);
				if (next.lang !== before) await syncPluginLanguage();
				return json({ ok: true, lang: next.lang });
			}
			case 'gslt':
				saveGslt(body.token);
				return json({ ok: true, gslt: maskedGslt() });
			case 'prefix':
				return json({ ok: true, ...(await setChatPrefix(body.prefix)) });
			case 'zombie':
				return json({ ok: true, ...writeZombieConfig(body.values || {}) });
			case 'modes/save':
				return json({ ok: true, mode: saveMode(body.id, body.mode || {}) });
			case 'modes/delete':
				deleteMode(body.id);
				return json({ ok: true });
			case 'modes/reset':
				resetMode(body.id);
				return json({ ok: true });
			default:
				return fail(L('Okänd endpoint', 'Unknown endpoint'), 404);
		}
	} catch (e) {
		return fail(e);
	}
}
