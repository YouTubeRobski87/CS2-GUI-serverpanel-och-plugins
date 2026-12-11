<script>
	import { onMount, onDestroy, tick } from 'svelte';
	import { api, fmtBytes, fmtDuration } from '$lib/api.js';
	import { t } from '$lib/i18n.svelte.js';
	import Icon from './Icon.svelte';

	let { ctx } = $props();

	// ------------------------------------------------------------ tillstånd
	let mc = $state(null); // status från /api/minecraft
	let form = $state(null); // redigerbara inställningar
	let players = $state([]); // kända spelare (online först)
	let defaultPermission = $state('member');
	let worlds = $state(null);
	let backups = $state(null);
	let busy = $state(false);
	let saving = $state(false);
	let sub = $state('overview');
	let host = $state(''); // spelaren som "hit" betyder (teleport, samla alla)
	let newName = $state('');
	let sayText = $state('');
	let newWorld = $state({ name: '', seed: '' });
	let timer;

	// konsol
	let logLines = $state([]);
	let logOffset = -1;
	let logFilter = $state('');
	let follow = $state(true);
	let command = $state('');
	let history = [];
	let histPos = -1;
	let logBox = $state();
	let logTimer;

	let online = $derived(players.filter((p) => p.online));
	let shownLog = $derived(logFilter.trim() ? logLines.filter((l) => l.toLowerCase().includes(logFilter.trim().toLowerCase())) : logLines);

	const SUBS = [
		{ id: 'overview', sv: 'Översikt', en: 'Overview', icon: 'grid' },
		{ id: 'players', sv: 'Spelare', en: 'Players', icon: 'users' },
		{ id: 'console', sv: 'Konsol och logg', en: 'Console and log', icon: 'terminal' },
		{ id: 'worlds', sv: 'Världar och backup', en: 'Worlds and backups', icon: 'map' },
		{ id: 'settings', sv: 'Inställningar', en: 'Settings', icon: 'sliders' }
	];

	// Startpaket: netherite och det man behöver för att komma igång.
	const KIT = [
		'netherite_helmet', 'netherite_chestplate', 'netherite_leggings', 'netherite_boots',
		'netherite_sword', 'netherite_pickaxe', 'netherite_axe', 'netherite_shovel',
		'shield', 'bow', 'arrow 64', 'golden_carrot 64', 'torch 64', 'bed', 'crafting_table', 'chest 4', 'oak_log 64', 'cobblestone 64'
	];
	// Snabbval för att ge enstaka föremål. id är Minecrafts eget namn på föremålet.
	const GIFTS = [
		{ id: 'netherite_sword', sv: 'Netherite-svärd', en: 'Netherite sword' },
		{ id: 'netherite_pickaxe', sv: 'Netherite-hacka', en: 'Netherite pickaxe' },
		{ id: 'bow', sv: 'Pilbåge', en: 'Bow' },
		{ id: 'arrow 64', sv: '64 pilar', en: '64 arrows' },
		{ id: 'golden_carrot 64', sv: '64 guldmorötter', en: '64 golden carrots' },
		{ id: 'torch 64', sv: '64 facklor', en: '64 torches' },
		{ id: 'bed', sv: 'Säng', en: 'Bed' },
		{ id: 'ender_eye 16', sv: '16 enderögon', en: '16 eyes of ender' },
		{ id: 'ender_chest', sv: 'Enderkista', en: 'Ender chest' },
		{ id: 'name_tag 5', sv: '5 namnskyltar', en: '5 name tags' },
		{ id: 'anvil', sv: 'Städ', en: 'Anvil' },
		{ id: 'enchanting_table', sv: 'Förtrollningsbord', en: 'Enchanting table' },
		{ id: 'stone_bricks 256', sv: '256 stentegel', en: '256 stone bricks' },
		{ id: 'flint_and_steel', sv: 'Tändstål', en: 'Flint and steel' }
	];
	// Förtrollningar läggs på det spelaren håller i handen.
	const ENCHANTS = [
		{ sv: 'Svärd', en: 'Sword', list: ['sharpness 5', 'fire_aspect 2', 'knockback 2', 'looting 3', 'unbreaking 3', 'mending 1'] },
		{ sv: 'Hacka', en: 'Pickaxe', list: ['efficiency 5', 'fortune 3', 'unbreaking 3', 'mending 1'] },
		{ sv: 'Yxa', en: 'Axe', list: ['sharpness 5', 'efficiency 5', 'unbreaking 3', 'mending 1'] },
		{ sv: 'Pilbåge', en: 'Bow', list: ['power 5', 'flame 1', 'infinity 1', 'punch 2', 'unbreaking 3'] },
		{ sv: 'Hjälm', en: 'Helmet', list: ['protection 4', 'respiration 3', 'aqua_affinity 1', 'unbreaking 3', 'mending 1'] },
		{ sv: 'Bröstplåt', en: 'Chestplate', list: ['protection 4', 'thorns 3', 'unbreaking 3', 'mending 1'] },
		{ sv: 'Byxor', en: 'Leggings', list: ['protection 4', 'swift_sneak 3', 'unbreaking 3', 'mending 1'] },
		{ sv: 'Skor', en: 'Boots', list: ['protection 4', 'feather_falling 4', 'depth_strider 3', 'soul_speed 3', 'unbreaking 3', 'mending 1'] }
	];
	const QUICK_CMDS = ['list', 'time set day', 'weather clear', 'gamerule keepinventory true', 'say Hej!'];

	// Namn med mellanslag behöver citattecken i kommandon.
	const q = (name) => (/\s/.test(name) ? `"${name}"` : name);

	// ------------------------------------------------------------ laddning
	async function load(initial = false) {
		try {
			mc = await api('minecraft');
			if (initial || !form) {
				const f = {};
				for (const field of mc.fields) {
					const v = mc.config[field.key];
					f[field.key] = field.type === 'bool' ? v === 'true' : v;
				}
				form = f;
			}
			if (mc.installed) await loadPlayers();
		} catch (e) {
			ctx.toast(e.message, 'error');
		}
	}
	async function loadPlayers() {
		try {
			const r = await api('minecraft/players');
			players = r.players;
			defaultPermission = r.defaultPermission;
			const on = r.players.filter((p) => p.online);
			if (!host || !on.some((p) => p.name === host)) host = on.find((p) => p.permission === 'operator')?.name || on[0]?.name || '';
		} catch {
			/* */
		}
	}
	async function loadWorlds() {
		try {
			[worlds, backups] = await Promise.all([api('minecraft/worlds'), api('minecraft/backups')]);
		} catch (e) {
			ctx.toast(e.message, 'error');
		}
	}
	async function loadLog(reset = false) {
		try {
			if (reset) {
				logOffset = -1;
				logLines = [];
			}
			const r = await api(`minecraft/log?offset=${logOffset}`);
			logLines = r.reset ? r.lines : [...logLines, ...r.lines].slice(-3000);
			logOffset = r.offset;
			if (follow) {
				await tick();
				if (logBox) logBox.scrollTop = logBox.scrollHeight;
			}
		} catch {
			/* */
		}
	}

	onMount(() => {
		load(true);
		timer = setInterval(() => load(false), 4000);
		logTimer = setInterval(() => sub === 'console' && loadLog(false), 1500);
	});
	onDestroy(() => {
		clearInterval(timer);
		clearInterval(logTimer);
	});

	function openSub(id) {
		sub = id;
		if (id === 'console') loadLog(true);
		if (id === 'worlds') loadWorlds();
	}

	// ------------------------------------------------------------ åtgärder
	async function act(path, okText, body = {}) {
		busy = true;
		try {
			const r = await api(path, body);
			if (okText) ctx.toast(okText);
			setTimeout(() => load(false), 1200);
			if (sub === 'console') setTimeout(() => loadLog(false), 1200);
			return r || true;
		} catch (e) {
			ctx.toast(e.message, 'error');
			return false;
		} finally {
			busy = false;
		}
	}
	const run = (commands, okText) => act('minecraft/commands', okText, { commands });

	async function save() {
		saving = true;
		try {
			await api('minecraft/config', { values: form });
			ctx.toast(mc.running ? t('Sparat – starta om servern så gäller det.', 'Saved – restart the server to apply.') : t('Sparat', 'Saved'));
			await load(false);
		} catch (e) {
			ctx.toast(e.message, 'error');
		} finally {
			saving = false;
		}
	}

	async function addName() {
		if (await act('minecraft/allowlist/add', t(`${newName.trim()} lades till`, `${newName.trim()} added`), { name: newName })) newName = '';
	}

	async function sendCommand() {
		const c = command.trim();
		if (!c) return;
		if (await act('minecraft/command', '', { command: c })) {
			history = [c, ...history.filter((h) => h !== c)].slice(0, 50);
			histPos = -1;
			command = '';
		}
	}
	function historyKey(e) {
		if (e.key === 'ArrowUp' && history.length) {
			e.preventDefault();
			histPos = Math.min(histPos + 1, history.length - 1);
			command = history[histPos];
		} else if (e.key === 'ArrowDown') {
			e.preventDefault();
			histPos = Math.max(histPos - 1, -1);
			command = histPos >= 0 ? history[histPos] : '';
		}
	}

	function kitFor(target) {
		return run(KIT.map((i) => `give ${target} ${i}`), t('Startpaketet skickades', 'Starter kit sent'));
	}
	function say() {
		const m = sayText.replace(/[\r\n]+/g, ' ').trim();
		if (!m) return;
		run([`say ${m}`], t('Meddelandet skickades', 'Message sent')).then((ok) => ok && (sayText = ''));
	}
	function tpHere(p) {
		if (!host) return ctx.toast(t('Välj vem "hit" är först', 'Choose who "here" is first'), 'error');
		run([`tp ${q(p.name)} ${q(host)}`], t(`${p.name} teleporterades till ${host}`, `${p.name} teleported to ${host}`));
	}
	function tpTo(p) {
		if (!host) return ctx.toast(t('Välj vem "hit" är först', 'Choose who "here" is first'), 'error');
		run([`tp ${q(host)} ${q(p.name)}`], t(`${host} teleporterades till ${p.name}`, `${host} teleported to ${p.name}`));
	}
	function kick(p) {
		if (!confirm(t(`Kasta ut ${p.name} från servern?`, `Kick ${p.name} from the server?`))) return;
		run([`kick ${q(p.name)}`], t(`${p.name} kastades ut`, `${p.name} was kicked`));
	}
	function setPermission(p, permission) {
		act('minecraft/permission', t(`${p.name} är nu ${permLabel(permission)}`, `${p.name} is now ${permLabel(permission)}`), { xuid: p.xuid, permission }).then(loadPlayers);
	}
	function permLabel(p) {
		return { visitor: t('besökare', 'visitor'), member: t('medlem', 'member'), operator: t('operatör', 'operator') }[p] || p;
	}
	function enchant(p, set) {
		run(set.list.map((e) => `enchant ${q(p.name)} ${e}`), t(`Förtrollade det ${p.name} håller i handen`, `Enchanted what ${p.name} is holding`));
	}

	async function switchWorld(w) {
		if (!confirm(t(`Byta till världen "${w.label}"? Servern startar om och alla åker ut en kort stund.`, `Switch to the world "${w.label}"? The server restarts and everyone is disconnected briefly.`))) return;
		const r = await act('minecraft/world', t(`Bytte till ${w.label}`, `Switched to ${w.label}`), { name: w.name });
		if (r) loadWorlds();
	}
	async function createWorld() {
		const n = newWorld.name.trim();
		if (!n) return;
		if (!confirm(t(`Skapa och byta till den nya världen "${n}"? Den nuvarande världen sparas och finns kvar.`, `Create and switch to the new world "${n}"? The current world is kept.`))) return;
		const r = await act('minecraft/world', t(`Ny värld: ${n}`, `New world: ${n}`), { name: n, create: true, seed: newWorld.seed });
		if (r) {
			newWorld = { name: '', seed: '' };
			loadWorlds();
		}
	}
	async function backupNow() {
		const r = await act('minecraft/backup', t('Backupen är klar', 'Backup done'));
		if (r) loadWorlds();
	}
	async function restore(b) {
		if (!confirm(t(`Återställa "${b.world}" från ${fmtDate(b.created)}? Den nuvarande versionen av världen döps om och sparas, den tas inte bort. Servern startar om.`, `Restore "${b.world}" from ${fmtDate(b.created)}? The current version of the world is renamed and kept, not deleted. The server restarts.`))) return;
		const r = await act('minecraft/backup/restore', t(`Återställde ${b.world}`, `Restored ${b.world}`), { name: b.name });
		if (r) loadWorlds();
	}

	function fmtDate(iso) {
		if (!iso) return '–';
		const d = new Date(iso);
		return d.toLocaleString('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
	}
	function lineClass(l) {
		if (/ERROR/.test(l)) return 'text-bad';
		if (/WARN/.test(l)) return 'text-warn';
		if (/Player (connected|Spawned)/.test(l)) return 'text-ok';
		if (/Player disconnected/.test(l)) return 'text-muted';
		return '';
	}
	const shortLine = (l) => l.replace(/^\[(\d{4}-\d{2}-\d{2} )?(\d{2}:\d{2}:\d{2})[^\]]*\]\s*/, '$2  ');
</script>

<div class="space-y-6">
	<!-- huvud -->
	<section class="card p-6 md:p-7 relative overflow-hidden">
		<div class="absolute -right-10 -top-16 size-64 rounded-full bg-ok/5 blur-3xl pointer-events-none"></div>
		<div class="flex flex-col lg:flex-row lg:items-end gap-6 justify-between relative">
			<div>
				<div class="label mb-2">Minecraft Bedrock</div>
				<h1 class="font-display font-extrabold text-3xl md:text-4xl tracking-tight">{mc?.config?.['server-name'] || 'Minecraft'}</h1>
				<div class="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
					{#if !mc}
						<span>{t('Laddar…', 'Loading…')}</span>
					{:else if !mc.installed}
						<span class="text-warn flex items-center gap-2"><Icon name="alert" class="size-4" /> {t(`Servern är inte installerad i ${mc.root}`, `The server is not installed in ${mc.root}`)}</span>
					{:else if mc.running}
						<span class="flex items-center gap-2"><span class="size-2.5 rounded-full bg-ok dot-live"></span> <span class="text-text">Online</span></span>
						<span class="flex items-center gap-2"><Icon name="users" class="size-4" /> {online.length} / {mc.config['max-players'] || '?'} {t('inne', 'online')}</span>
						<span class="flex items-center gap-2"><Icon name="clock" class="size-4" /> {t('upp', 'up')} {fmtDuration(Date.now() - new Date(mc.startedAt).getTime())}</span>
						<span class="flex items-center gap-2"><Icon name="memory" class="size-4" /> {fmtBytes(mc.memBytes)}</span>
						<span class="flex items-center gap-2"><Icon name="map" class="size-4" /> {mc.level || '–'}</span>
					{:else}
						<span class="flex items-center gap-2"><span class="size-2.5 rounded-full bg-bad"></span> {t('Servern är avstängd', 'Server is offline')}</span>
					{/if}
				</div>
			</div>
			{#if mc?.installed}
				<div class="flex flex-wrap gap-2.5">
					{#if !mc.running}
						<button class="btn btn-primary !px-6 !py-3 !text-[15px]" disabled={busy} onclick={() => act('minecraft/start', t('Startar Minecraft…', 'Starting Minecraft…'))}>
							<Icon name="play" class="size-4" /> {t('Starta', 'Start')}
						</button>
					{:else}
						<button class="btn !px-5 !py-3" disabled={busy} onclick={() => act('minecraft/restart', t('Startar om Minecraft…', 'Restarting Minecraft…'))}>
							<Icon name="restart" class="size-4" /> {t('Starta om', 'Restart')}
						</button>
						<button class="btn btn-danger !px-5 !py-3" disabled={busy} onclick={() => act('minecraft/stop', t('Minecraft är stoppad', 'Minecraft stopped'))}>
							<Icon name="stop" class="size-4" /> {t('Stoppa', 'Stop')}
						</button>
					{/if}
				</div>
			{/if}
		</div>
	</section>

	{#if mc?.installed}
		<!-- underflikar -->
		<nav class="flex flex-wrap gap-2" aria-label={t('Minecraft-sektioner', 'Minecraft sections')}>
			{#each SUBS as s}
				<button
					class="btn btn-sm {sub === s.id ? '!border-amber/60 !text-amber-2 !bg-amber/10' : ''}"
					aria-current={sub === s.id ? 'page' : undefined}
					onclick={() => openSub(s.id)}
				>
					<Icon name={s.icon} class="size-4" /> {t(s.sv, s.en)}
					{#if s.id === 'players' && online.length}<span class="num text-ok">{online.length}</span>{/if}
				</button>
			{/each}
		</nav>

		{#if mc.running && online.length}
			<div class="flex flex-wrap items-center gap-3 text-sm">
				<label class="text-dim" for="mc-host">{t('"Hit" betyder', '"Here" means')}</label>
				<select id="mc-host" class="input !w-auto" bind:value={host}>
					{#each online as p}<option value={p.name}>{p.name}</option>{/each}
				</select>
				<span class="text-xs text-dim">{t('Används när du teleporterar någon hit eller samlar alla.', 'Used when teleporting someone here or gathering everyone.')}</span>
			</div>
		{/if}

		<!-- ÖVERSIKT -->
		{#if sub === 'overview'}
			<div class="grid lg:grid-cols-3 gap-6">
				<section class="card p-5 space-y-3">
					<div class="label">{t('Inne just nu', 'Online now')}</div>
					{#each online as p}
						<div class="flex items-center gap-2 text-sm"><span class="size-2 rounded-full bg-ok"></span> {p.name} <span class="text-xs text-dim ml-auto">{permLabel(p.permission)}</span></div>
					{:else}
						<p class="text-sm text-muted">{mc.running ? t('Ingen är inne.', 'Nobody is online.') : t('Servern är avstängd.', 'The server is offline.')}</p>
					{/each}
					{#if online.length}
						<button class="btn btn-sm w-full" onclick={() => openSub('players')}><Icon name="users" class="size-4" /> {t('Hantera spelare', 'Manage players')}</button>
					{/if}
				</section>

				<section class="card p-5 space-y-4 lg:col-span-2">
					<div class="label">{t('Snabbknappar', 'Quick actions')}</div>
					{#if !mc.running}
						<p class="text-sm text-muted">{t('Starta servern för att använda snabbknapparna.', 'Start the server to use the quick actions.')}</p>
					{:else}
						<div class="space-y-3">
							<div class="flex flex-wrap gap-2">
								<span class="text-xs text-dim w-28 pt-2">{t('Tid och väder', 'Time and weather')}</span>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['time set day'], t('Det är dag', "It's day"))}>{t('Dag', 'Day')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['time set night'], t('Det är natt', "It's night"))}>{t('Natt', 'Night')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['weather clear'], t('Klart väder', 'Clear weather'))}>{t('Klart väder', 'Clear')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['weather rain'], t('Regn', 'Rain'))}>{t('Regn', 'Rain')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule dodaylightcycle false'], t('Tiden står still', 'Time is frozen'))}>{t('Frys tiden', 'Freeze time')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule dodaylightcycle true'], t('Tiden går igen', 'Time runs again'))}>{t('Låt tiden gå', 'Unfreeze time')}</button>
							</div>
							<div class="flex flex-wrap gap-2">
								<span class="text-xs text-dim w-28 pt-2">{t('Regler', 'Rules')}</span>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule keepinventory true'], t('Keep inventory på', 'Keep inventory on'))}>Keep inventory {t('på', 'on')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule keepinventory false'], t('Keep inventory av', 'Keep inventory off'))}>Keep inventory {t('av', 'off')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule pvp true'], t('PvP på', 'PvP on'))}>PvP {t('på', 'on')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule pvp false'], t('PvP av', 'PvP off'))}>PvP {t('av', 'off')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule domobspawning false'], t('Inga nya monster', 'No new mobs'))}>{t('Monster av', 'Mobs off')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamerule domobspawning true'], t('Monster på', 'Mobs on'))}>{t('Monster på', 'Mobs on')}</button>
							</div>
							<div class="flex flex-wrap gap-2">
								<span class="text-xs text-dim w-28 pt-2">{t('Spelläge för alla', 'Game mode, all')}</span>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamemode survival @a'], t('Alla i överlevnad', 'Everyone in survival'))}>{t('Överlevnad', 'Survival')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamemode creative @a'], t('Alla i kreativt', 'Everyone in creative'))}>{t('Kreativt', 'Creative')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['gamemode adventure @a'], t('Alla i äventyr', 'Everyone in adventure'))}>{t('Äventyr', 'Adventure')}</button>
							</div>
							<div class="flex flex-wrap gap-2">
								<span class="text-xs text-dim w-28 pt-2">{t('Svårighet', 'Difficulty')}</span>
								{#each [['peaceful', 'Fridfull', 'Peaceful'], ['easy', 'Lätt', 'Easy'], ['normal', 'Normal', 'Normal'], ['hard', 'Svår', 'Hard']] as [id, sv, en]}
									<button class="btn btn-sm" disabled={busy} onclick={() => run([`difficulty ${id}`], t(`Svårighet: ${sv}`, `Difficulty: ${en}`))}>{t(sv, en)}</button>
								{/each}
							</div>
							<div class="flex flex-wrap gap-2">
								<span class="text-xs text-dim w-28 pt-2">{t('Alla spelare', 'All players')}</span>
								<button class="btn btn-sm" disabled={busy || !host} onclick={() => run([`tp @a ${q(host)}`], t(`Alla samlades hos ${host}`, `Everyone gathered at ${host}`))}><Icon name="users" class="size-4" /> {t('Samla alla hit', 'Gather everyone here')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => kitFor('@a')}>{t('Startpaket till alla', 'Starter kit for all')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['effect @a instant_health 1 10 true', 'effect @a saturation 5 10 true'], t('Alla är läkta och mätta', 'Everyone healed and fed'))}>{t('Läk och mätta alla', 'Heal and feed all')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run(['effect @a night_vision 600 0 true'], t('Mörkerseende i 10 minuter', 'Night vision for 10 minutes'))}>{t('Mörkerseende', 'Night vision')}</button>
							</div>
						</div>
						<form class="flex gap-2 border-t border-line pt-4" onsubmit={(e) => (e.preventDefault(), say())}>
							<input class="input" type="text" maxlength="200" placeholder={t('Meddelande till alla i spelet', 'Message to everyone in game')} bind:value={sayText} />
							<button class="btn" disabled={busy || !sayText.trim()}><Icon name="message" class="size-4" /> {t('Säg', 'Say')}</button>
						</form>
					{/if}
				</section>
			</div>

			<section class="card p-5 grid md:grid-cols-3 gap-5 text-sm">
				<div>
					<div class="label mb-2">{t('Anslut hemma', 'Connect at home')}</div>
					<div class="mono text-text">{mc.address}</div>
				</div>
				<div>
					<div class="label mb-2">{t('Port', 'Port')}</div>
					<div class="mono text-text">{mc.port} <span class="text-dim">({mc.transport})</span></div>
				</div>
				<div class="text-xs text-dim">{t('I spelet: Spela → Servrar → Lägg till server, eller via Vänner om Xbox Broadcast körs.', 'In game: Play → Servers → Add server, or via Friends if Xbox Broadcast is running.')}</div>
			</section>

		<!-- SPELARE -->
		{:else if sub === 'players'}
			<section class="card p-5 space-y-4">
				<div class="flex items-center justify-between gap-3 flex-wrap">
					<div class="label">{t('Spelare', 'Players')}</div>
					<span class="text-xs text-dim">{t(`Nya spelare blir ${permLabel(defaultPermission)}.`, `New players become ${permLabel(defaultPermission)}.`)}</span>
				</div>
				{#each players as p (p.xuid)}
					<div class="border border-line rounded-lg p-4 space-y-3 {p.online ? '' : 'opacity-70'}">
						<div class="flex items-center gap-3 flex-wrap">
							<span class="size-2.5 rounded-full {p.online ? 'bg-ok' : 'bg-dim'}"></span>
							<span class="font-semibold">{p.name}</span>
							<span class="text-xs text-dim">{p.online ? 'online' : 'offline'}</span>
							<label class="ml-auto flex items-center gap-2 text-xs text-dim">
								{t('Behörighet', 'Permission')}
								<select class="input !w-auto !py-1" value={p.permission} disabled={busy} onchange={(e) => setPermission(p, e.currentTarget.value)}>
									<option value="visitor">{permLabel('visitor')}</option>
									<option value="member">{permLabel('member')}</option>
									<option value="operator">{permLabel('operator')}</option>
								</select>
							</label>
						</div>
						{#if p.online}
							<div class="flex flex-wrap gap-2">
								<button class="btn btn-sm" disabled={busy || !host || host === p.name} onclick={() => tpHere(p)}><Icon name="swap" class="size-4" /> {t('Teleportera hit', 'Teleport here')}</button>
								<button class="btn btn-sm" disabled={busy || !host || host === p.name} onclick={() => tpTo(p)}>{t(`Teleportera ${host || 'mig'} dit`, `Teleport ${host || 'me'} there`)}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => kitFor(q(p.name))}>{t('Startpaket', 'Starter kit')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run([`effect ${q(p.name)} instant_health 1 10 true`, `effect ${q(p.name)} saturation 5 10 true`], t(`${p.name} är läkt`, `${p.name} healed`))}>{t('Läk och mätta', 'Heal and feed')}</button>
								<button class="btn btn-sm" disabled={busy} onclick={() => run([`xp 30L ${q(p.name)}`], t(`${p.name} fick 30 nivåer`, `${p.name} got 30 levels`))}>+30 {t('nivåer', 'levels')}</button>
								{#each [['survival', 'Överlevnad', 'Survival'], ['creative', 'Kreativt', 'Creative'], ['adventure', 'Äventyr', 'Adventure']] as [gm, sv, en]}
									<button class="btn btn-sm" disabled={busy} onclick={() => run([`gamemode ${gm} ${q(p.name)}`], t(`${p.name}: ${sv}`, `${p.name}: ${en}`))}>{t(sv, en)}</button>
								{/each}
								<button class="btn btn-sm btn-danger" disabled={busy} onclick={() => kick(p)}><Icon name="ban" class="size-4" /> {t('Kicka', 'Kick')}</button>
							</div>
							<details class="text-sm">
								<summary class="cursor-pointer text-muted hover:text-text">{t('Ge föremål och förtrolla', 'Give items and enchant')}</summary>
								<div class="mt-3 space-y-3">
									<div class="flex flex-wrap gap-2">
										{#each GIFTS as g}
											<button class="btn btn-sm" disabled={busy} onclick={() => run([`give ${q(p.name)} ${g.id}`], t(`${p.name} fick ${g.sv.toLowerCase()}`, `${p.name} got ${g.en.toLowerCase()}`))}>{t(g.sv, g.en)}</button>
										{/each}
									</div>
									<div>
										<div class="text-xs text-dim mb-2">{t('Förtrolla det spelaren håller i handen (max nivå):', 'Enchant what the player is holding (max level):')}</div>
										<div class="flex flex-wrap gap-2">
											{#each ENCHANTS as set}
												<button class="btn btn-sm" disabled={busy} onclick={() => enchant(p, set)}>{t(set.sv, set.en)}</button>
											{/each}
										</div>
									</div>
								</div>
							</details>
						{/if}
					</div>
				{:else}
					<p class="text-sm text-muted">{t('Inga spelare har anslutit ännu enligt loggen.', 'No players have joined yet according to the log.')}</p>
				{/each}
				<p class="text-xs text-dim">{t('Medlemmar kan bygga och slåss. Besökare kan bara gå runt och titta. Operatörer kan dessutom använda kommandon. Ändringen gäller direkt.', 'Members can build and fight. Visitors can only walk around and look. Operators can also use commands. Changes apply immediately.')}</p>
			</section>

		<!-- KONSOL -->
		{:else if sub === 'console'}
			<section class="card p-5 space-y-3">
				<div class="flex items-center gap-3 flex-wrap">
					<div class="label">{t('Serverns logg', 'Server log')}</div>
					<input class="input !w-56 ml-auto" type="search" placeholder={t('Filtrera…', 'Filter…')} bind:value={logFilter} />
					<label class="flex items-center gap-2 text-xs text-dim cursor-pointer"><input type="checkbox" bind:checked={follow} class="accent-amber-500" /> {t('Följ', 'Follow')}</label>
					<button class="btn btn-sm" onclick={() => loadLog(true)}><Icon name="refresh" class="size-4" /></button>
				</div>
				<div bind:this={logBox} class="mono text-[12.5px] leading-relaxed bg-ink border border-line rounded-lg p-3 h-[460px] overflow-auto whitespace-pre-wrap break-words" role="log" aria-live="polite">
					{#each shownLog as l}
						<div class={lineClass(l)}>{shortLine(l)}</div>
					{:else}
						<div class="text-dim">{t('Ingen logg än. Loggen skrivs till server-output.log i serverns mapp.', 'No log yet. The log is written to server-output.log in the server folder.')}</div>
					{/each}
				</div>
				{#if mc.running && mc.commandsEnabled}
					<form class="flex gap-2" onsubmit={(e) => (e.preventDefault(), sendCommand())}>
						<span class="mono text-amber pt-2">&gt;</span>
						<input class="input mono" type="text" maxlength="400" placeholder="list" bind:value={command} onkeydown={historyKey} aria-label={t('Konsolkommando', 'Console command')} />
						<button class="btn btn-primary" disabled={busy || !command.trim()}><Icon name="send" class="size-4" /> {t('Skicka', 'Send')}</button>
					</form>
					<div class="flex flex-wrap gap-2 items-center">
						<span class="text-xs text-dim">{t('Skriv utan snedstreck. Pil upp hämtar tidigare kommandon.', 'Type without a slash. Arrow up recalls earlier commands.')}</span>
						{#each QUICK_CMDS as c}<button class="btn btn-sm mono" onclick={() => (command = c)}>{c}</button>{/each}
					</div>
				{:else if !mc.running}
					<p class="text-xs text-dim">{t('Starta servern för att skicka kommandon.', 'Start the server to send commands.')}</p>
				{/if}
			</section>

		<!-- VÄRLDAR OCH BACKUP -->
		{:else if sub === 'worlds'}
			<div class="grid lg:grid-cols-2 gap-6">
				<section class="card p-5 space-y-4">
					<div class="label">{t('Världar', 'Worlds')}</div>
					{#if !worlds}
						<p class="text-sm text-muted">{t('Laddar…', 'Loading…')}</p>
					{:else}
						{#each worlds.worlds as w (w.name)}
							<div class="flex items-center gap-3 border border-line rounded-lg p-3 {w.active ? '!border-amber/50 bg-amber/5' : ''}">
								<div class="min-w-0">
									<div class="font-semibold truncate">{w.label}</div>
									<div class="text-xs text-dim">{fmtBytes(w.bytes)} · {t('ändrad', 'changed')} {fmtDate(w.changed)}</div>
								</div>
								{#if w.active}
									<span class="ml-auto text-xs text-amber-2">{t('Aktiv', 'Active')}</span>
								{:else}
									<button class="btn btn-sm ml-auto" disabled={busy} onclick={() => switchWorld(w)}>{t('Byt hit', 'Switch')}</button>
								{/if}
							</div>
						{/each}
						<form class="border-t border-line pt-4 space-y-3" onsubmit={(e) => (e.preventDefault(), createWorld())}>
							<div class="label">{t('Ny värld', 'New world')}</div>
							<div class="grid sm:grid-cols-2 gap-3">
								<label class="block"><span class="text-xs text-dim">{t('Namn', 'Name')}</span><input class="input mt-1" type="text" maxlength="60" bind:value={newWorld.name} /></label>
								<label class="block"><span class="text-xs text-dim">{t('Seed (valfritt)', 'Seed (optional)')}</span><input class="input mt-1 mono" type="text" maxlength="21" placeholder="-8647751576211178654" bind:value={newWorld.seed} /></label>
							</div>
							<div class="flex items-center justify-between gap-3 flex-wrap">
								<p class="text-xs text-dim">{t('Servern startar om med den nya världen. Den gamla finns kvar och går att byta tillbaka till.', 'The server restarts with the new world. The old one is kept and you can switch back.')}</p>
								<button class="btn btn-primary" disabled={busy || !newWorld.name.trim()}><Icon name="plus" class="size-4" /> {t('Skapa', 'Create')}</button>
							</div>
						</form>
					{/if}
				</section>

				<section class="card p-5 space-y-4">
					<div class="flex items-center justify-between gap-3 flex-wrap">
						<div class="label">{t('Backuper', 'Backups')}</div>
						<button class="btn btn-sm btn-primary" disabled={busy || !backups?.scriptOk} onclick={backupNow}><Icon name="database" class="size-4" /> {t('Ta backup nu', 'Back up now')}</button>
					</div>
					{#if !backups}
						<p class="text-sm text-muted">{t('Laddar…', 'Loading…')}</p>
					{:else}
						<p class="text-xs text-dim">{t(`Sparas i ${backups.dir}. Varje natt tas en backup automatiskt, och de 14 senaste sparas.`, `Saved in ${backups.dir}. A backup is taken automatically every night, and the latest 14 are kept.`)}</p>
						<div class="space-y-2 max-h-[460px] overflow-auto">
							{#each backups.backups as b (b.name)}
								<div class="flex items-center gap-3 border border-line rounded-lg p-3">
									<div class="min-w-0">
										<div class="text-sm truncate">{b.world}</div>
										<div class="text-xs text-dim">{fmtDate(b.created)} · {fmtBytes(b.bytes)}</div>
									</div>
									<button class="btn btn-sm ml-auto" disabled={busy} onclick={() => restore(b)}><Icon name="restart" class="size-4" /> {t('Återställ', 'Restore')}</button>
								</div>
							{:else}
								<p class="text-sm text-muted">{t('Inga backuper hittades.', 'No backups found.')}</p>
							{/each}
						</div>
					{/if}
				</section>
			</div>

		<!-- INSTÄLLNINGAR -->
		{:else if sub === 'settings'}
			<section class="card p-5 space-y-4">
				<div class="label">{t('Serverinställningar', 'Server settings')}</div>
				{#if form}
					<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
						{#each mc.fields.filter((f) => f.type !== 'bool') as f}
							<label class="block">
								<span class="text-xs text-dim">{f.label}</span>
								{#if f.type === 'select'}
									<select class="input mt-1" bind:value={form[f.key]}>
										{#each f.options as o}<option value={o}>{o}</option>{/each}
									</select>
								{:else if f.type === 'number'}
									<input class="input mt-1" type="number" min={f.min} max={f.max} bind:value={form[f.key]} />
								{:else}
									<input class="input mt-1" type="text" maxlength="64" bind:value={form[f.key]} />
								{/if}
							</label>
						{/each}
					</div>
					<div class="grid sm:grid-cols-2 gap-2">
						{#each mc.fields.filter((f) => f.type === 'bool') as f}
							<label class="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" bind:checked={form[f.key]} class="accent-amber-500" /> {f.label}</label>
						{/each}
					</div>
					<div class="flex items-center justify-between gap-3 flex-wrap">
						<p class="text-xs text-dim">{t('Ändringar gäller när servern startas om.', 'Changes apply when the server restarts.')}</p>
						<button class="btn btn-primary" disabled={saving} onclick={save}><Icon name="check" class="size-4" /> {t('Spara', 'Save')}</button>
					</div>
				{/if}
			</section>

			<section class="card p-5 space-y-4">
				<div class="label">{t('Vitlista', 'Allow list')}</div>
				<p class="text-xs text-dim">
					{mc.config['allow-list'] === 'true'
						? t('Bara dessa gamertags kommer in. Ändringen gäller direkt.', 'Only these gamertags can join. Changes apply immediately.')
						: t('Vitlistan är avstängd – alla med adressen kommer in.', 'The allow list is off – anyone with the address can join.')}
				</p>
				<div class="flex flex-wrap gap-2">
					{#each mc.allowlist as name}
						<span class="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm">
							{name}
							<button class="text-dim hover:text-bad" aria-label={t(`Ta bort ${name}`, `Remove ${name}`)} disabled={busy} onclick={() => act('minecraft/allowlist/remove', t(`${name} togs bort`, `${name} removed`), { name })}>
								<Icon name="x" class="size-3.5" />
							</button>
						</span>
					{:else}
						<span class="text-sm text-muted">{t('Ingen på vitlistan ännu', 'No one on the allow list yet')}</span>
					{/each}
				</div>
				<form class="flex gap-2" onsubmit={(e) => (e.preventDefault(), addName())}>
					<input class="input" type="text" maxlength="16" placeholder={t('Gamertag', 'Gamertag')} bind:value={newName} />
					<button class="btn" disabled={busy || !newName.trim()}><Icon name="plus" class="size-4" /> {t('Lägg till', 'Add')}</button>
				</form>
			</section>
		{/if}
	{/if}
</div>
