<script>
	import { onMount, onDestroy } from 'svelte';
	import { api, fmtBytes, fmtDuration } from '$lib/api.js';
	import { t } from '$lib/i18n.svelte.js';
	import Icon from './Icon.svelte';

	let { ctx } = $props();

	let mc = $state(null); // status från /api/minecraft
	let form = $state(null); // redigerbara värden
	let busy = $state(false);
	let saving = $state(false);
	let newName = $state('');
	let command = $state('');
	let giveTo = $state('');
	let timer;

	// Snabbval för att ge föremål. id är Minecrafts eget namn på föremålet.
	const GIFTS = [
		{ id: 'netherite_sword', sv: 'Netherite-svärd', en: 'Netherite sword' },
		{ id: 'netherite_pickaxe', sv: 'Netherite-hacka', en: 'Netherite pickaxe' },
		{ id: 'netherite_axe', sv: 'Netherite-yxa', en: 'Netherite axe' },
		{ id: 'bow', sv: 'Pilbåge', en: 'Bow' },
		{ id: 'arrow 64', sv: '64 pilar', en: '64 arrows' },
		{ id: 'cooked_beef 32', sv: '32 stekt kött', en: '32 steak' },
		{ id: 'torch 64', sv: '64 facklor', en: '64 torches' },
		{ id: 'bed', sv: 'Säng', en: 'Bed' }
	];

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
			if (!giveTo && mc.allowlist.length) giveTo = mc.allowlist[0];
		} catch (e) {
			ctx.toast(e.message, 'error');
		}
	}
	onMount(() => {
		load(true);
		timer = setInterval(() => load(false), 4000);
	});
	onDestroy(() => clearInterval(timer));

	async function act(path, okText, body = {}) {
		busy = true;
		try {
			await api(path, body);
			if (okText) ctx.toast(okText);
			setTimeout(() => load(false), 1500);
			return true;
		} catch (e) {
			ctx.toast(e.message, 'error');
			return false;
		} finally {
			busy = false;
		}
	}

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
		if (await act('minecraft/command', t('Kommandot skickades', 'Command sent'), { command })) command = '';
	}

	function give(item) {
		if (!giveTo) return ctx.toast(t('Välj en spelare först', 'Choose a player first'), 'error');
		act('minecraft/command', t(`Skickade till ${giveTo}`, `Sent to ${giveTo}`), { command: `give "${giveTo}" ${item}` });
	}
</script>

<div class="space-y-6">
	<section class="card p-6 md:p-7 relative overflow-hidden">
		<div class="absolute -right-10 -top-16 size-64 rounded-full bg-ok/5 blur-3xl pointer-events-none"></div>
		<div class="flex flex-col lg:flex-row lg:items-end gap-6 justify-between relative">
			<div>
				<div class="label mb-2">{t('Annat spel', 'Other game')}</div>
				<h1 class="font-display font-extrabold text-3xl md:text-4xl tracking-tight">Minecraft Bedrock</h1>
				<div class="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
					{#if !mc}
						<span>{t('Laddar…', 'Loading…')}</span>
					{:else if !mc.installed}
						<span class="text-warn flex items-center gap-2"><Icon name="alert" class="size-4" /> {t(`Servern är inte installerad i ${mc.root}`, `The server is not installed in ${mc.root}`)}</span>
					{:else if mc.running}
						<span class="flex items-center gap-2"><span class="size-2.5 rounded-full bg-ok dot-live"></span> <span class="text-text">Online</span></span>
						<span class="flex items-center gap-2"><Icon name="clock" class="size-4" /> {t('upp', 'up')} {fmtDuration(Date.now() - new Date(mc.startedAt).getTime())}</span>
						<span class="flex items-center gap-2"><Icon name="memory" class="size-4" /> {fmtBytes(mc.memBytes)}</span>
						<span class="mono text-dim">PID {mc.pid}</span>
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
		{#if mc?.running}
			<p class="mt-5 text-xs text-dim relative">
				{t('Stoppa sparar världen först. Servern startar om sig själv om den kraschar.', 'Stop saves the world first. The server restarts itself if it crashes.')}
			</p>
		{/if}
	</section>

	{#if mc?.installed}
		<div class="grid lg:grid-cols-3 gap-6">
			<section class="card p-5 space-y-4">
				<div class="label">{t('Anslut', 'Connect')}</div>
				<div>
					<div class="text-xs text-dim mb-1">{t('Hemma (samma nätverk)', 'At home (same network)')}</div>
					<div class="mono text-text">{mc.address}</div>
				</div>
				<div class="text-sm text-muted space-y-1">
					<div>{t('Port att öppna i routern (TCP+UDP):', 'Port to open in the router (TCP+UDP):')}</div>
					<div class="mono text-text">{mc.port}</div>
				</div>
				<p class="text-xs text-dim">{t('I spelet: Spela → Servrar → Lägg till server. Switch behöver DNS-knepet (BedrockConnect).', 'In game: Play → Servers → Add server. Switch needs the DNS trick (BedrockConnect).')}</p>
				<div class="border-t border-line pt-4 text-sm">
					<div class="text-xs text-dim mb-1">{t('Värld', 'World')}</div>
					<div class="text-text">{mc.level || '–'}</div>
				</div>
			</section>

			<section class="card p-5 space-y-4 lg:col-span-2">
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
		</div>

		{#if mc.running && mc.commandsEnabled}
			<section class="card p-5 space-y-4">
				<div class="label">{t('Ge föremål', 'Give items')}</div>
				<div class="flex flex-wrap items-center gap-3">
					<label class="text-xs text-dim" for="mc-give-to">{t('Till', 'To')}</label>
					<select id="mc-give-to" class="input !w-auto" bind:value={giveTo}>
						{#each mc.allowlist as name}<option value={name}>{name}</option>{/each}
					</select>
				</div>
				<div class="flex flex-wrap gap-2">
					{#each GIFTS as g}
						<button class="btn" disabled={busy} onclick={() => give(g.id)}>{t(g.sv, g.en)}</button>
					{/each}
				</div>
				<p class="text-xs text-dim">{t('Spelaren måste vara inne på servern.', 'The player must be on the server.')}</p>

				<div class="border-t border-line pt-4">
					<div class="label mb-2">{t('Konsolkommando', 'Console command')}</div>
					<form class="flex gap-2" onsubmit={(e) => (e.preventDefault(), sendCommand())}>
						<input class="input mono" type="text" maxlength="400" placeholder="time set day" bind:value={command} />
						<button class="btn btn-primary" disabled={busy || !command.trim()}><Icon name="send" class="size-4" /> {t('Skicka', 'Send')}</button>
					</form>
					<p class="mt-2 text-xs text-dim">{t('Svaret syns i serverns konsolfönster. Exempel: time set day, weather clear, say Hej!', 'The reply shows in the server console window. Examples: time set day, weather clear, say Hi!')}</p>
				</div>
			</section>
		{/if}

		<section class="card p-5 space-y-4">
			<div class="label">{t('Inställningar', 'Settings')}</div>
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
	{/if}
</div>
