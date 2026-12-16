<script>
	import { onMount } from 'svelte';
	import { api } from '$lib/api.js';
	import { t } from '$lib/i18n.svelte.js';
	import { PAL_ITEMS, PAL_KITS, PAL_CATS } from '$lib/palworld-items.js';
	import Icon from './Icon.svelte';

	let { ps, ctx } = $props();

	let info = $state(null);
	let busy = $state(false);
	let target = $state('');
	let cart = $state([]); // { id, amount }
	let cat = $state('food');
	let q = $state('');
	let customId = $state('');
	let customAmount = $state(1);
	let palId = $state('');
	let palLevel = $state(10);

	const byId = new Map(PAL_ITEMS.map((x) => [x.id, x]));
	const name = (id) => (byId.has(id) ? t(byId.get(id).sv, byId.get(id).en) : id);

	async function load() {
		try {
			info = await api('palworld/give');
		} catch (e) {
			ctx.toast(e.message, 'error');
		}
	}
	onMount(load);

	// Välj första spelaren automatiskt, och släpp valet om spelaren loggar ut.
	$effect(() => {
		const ids = ps.players.map((p) => p.userId);
		if (!ids.includes(target)) target = ids[0] || '';
	});

	const shown = $derived.by(() => {
		const s = q.trim().toLowerCase();
		return PAL_ITEMS.filter((x) => (s ? `${x.id} ${x.sv} ${x.en}`.toLowerCase().includes(s) : x.cat === cat));
	});
	const ready = $derived(info?.palDefender && info?.rcon && ps.running && ps.api);

	function add(id, amount = 1) {
		const e = cart.find((x) => x.id === id);
		if (e) e.amount = Number(e.amount) + Number(amount);
		else cart.push({ id, amount: Number(amount) || 1 });
	}
	const kit = (k) => k.items.forEach(([id, n]) => add(id, n));

	async function post(path, body, okText) {
		busy = true;
		try {
			const r = await api(path, body);
			ctx.toast(okText + (r.reply ? ` – ${r.reply}` : ''));
			return true;
		} catch (e) {
			ctx.toast(e.message, 'error');
			return false;
		} finally {
			busy = false;
		}
	}
	const who = () => ps.players.find((p) => p.userId === target)?.name || target;

	async function give(items) {
		if (await post('palworld/give', { userId: target, name: who(), items }, t(`Gav föremål till ${who()}`, `Gave items to ${who()}`))) cart = [];
	}
	async function givePal() {
		if (await post('palworld/give', { kind: 'pal', userId: target, name: who(), palId: palId.trim(), level: palLevel }, t(`Gav en Pal till ${who()}`, `Gave a Pal to ${who()}`))) palId = '';
	}
	async function enableRcon() {
		if (await post('palworld/give/rcon', {}, ps.running ? t('RCON påslaget – starta om servern', 'RCON enabled – restart the server') : t('RCON påslaget', 'RCON enabled'))) load();
	}
	async function install() {
		if (await post('palworld/give/install', {}, t('PalDefender installerat – starta servern', 'PalDefender installed – start the server'))) load();
	}
</script>

<section class="card p-5 space-y-4">
	<div class="flex items-center justify-between gap-3 flex-wrap">
		<div class="label">{t('Ge föremål', 'Give items')}</div>
		{#if info}
			<div class="flex gap-4 text-xs">
				<span class={info.palDefender ? 'text-ok' : 'text-warn'}>PalDefender {info.palDefender ? t('installerat', 'installed') : t('saknas', 'missing')}</span>
				<span class={info.rcon ? 'text-ok' : 'text-warn'}>RCON {info.rcon ? t('på', 'on') : t('av', 'off')}</span>
			</div>
		{/if}
	</div>

	{#if info && !info.palDefender}
		<div class="rounded-lg border border-warn/30 bg-warn/5 p-4 text-sm space-y-3">
			<p>{t('Palworld kan inte ge föremål själv – det kräver servermodden PalDefender (gratis, körs bara på servern, spelarna behöver inget installera).', 'Palworld cannot give items by itself – it needs the server mod PalDefender (free, server side only, players install nothing).')}</p>
			<p class="text-xs text-dim">{t('Knappen laddar ner senaste PalDefender_Windows.zip från GitHub och packar upp den i Pal\\Binaries\\Win64. Servern måste vara stoppad. PalDefender är också ett anti-fusk: läs Config.json i mappen PalDefender efter första starten.', 'The button downloads the latest PalDefender_Windows.zip from GitHub and extracts it into Pal\\Binaries\\Win64. The server must be stopped. PalDefender is also an anti-cheat: review Config.json in the PalDefender folder after the first start.')}</p>
			<button class="btn btn-primary" disabled={busy || ps.running} onclick={install}><Icon name="download" class="size-4" /> {ps.running ? t('Stoppa servern först', 'Stop the server first') : t('Installera PalDefender', 'Install PalDefender')}</button>
		</div>
	{/if}
	{#if info && !info.rcon}
		<div class="rounded-lg border border-warn/30 bg-warn/5 p-4 text-sm space-y-3">
			<p>{t('Panelen skickar kommandona till PalDefender via serverns RCON, som är avstängt. Det skyddas av adminlösenordet och används bara lokalt – öppna inte porten', 'The panel sends the commands to PalDefender over the server RCON, which is off. It is protected by the admin password and only used locally – do not open port')} <span class="mono">{info.rconPort}</span> {t('i routern.', 'in the router.')}</p>
			<button class="btn btn-primary" disabled={busy} onclick={enableRcon}><Icon name="check" class="size-4" /> {t('Slå på RCON', 'Enable RCON')}</button>
		</div>
	{/if}
	{#if info?.palDefender && info?.rcon && ps.running && !ps.api}
		<p class="text-sm text-warn">{t('Om du nyss installerade PalDefender eller slog på RCON: starta om servern.', 'If you just installed PalDefender or enabled RCON: restart the server.')}</p>
	{/if}

	<div class="grid md:grid-cols-[1fr_auto] gap-3 items-end">
		<label class="block">
			<span class="text-xs text-dim">{t('Till spelare', 'To player')}</span>
			<select class="input mt-1" bind:value={target} disabled={!ps.players.length}>
				{#if !ps.players.length}<option value="">{t('Ingen är inne', 'Nobody online')}</option>{/if}
				{#each ps.players as p (p.userId)}<option value={p.userId}>{p.name} ({p.userId})</option>{/each}
			</select>
		</label>
	</div>

	<div>
		<div class="text-xs text-dim mb-2">{t('Snabbpaket – ges direkt', 'Quick packs – given right away')}</div>
		<div class="flex flex-wrap gap-2">
			{#each PAL_KITS as k (k.id)}
				<button class="btn btn-sm" disabled={busy || !ready || !target} title={k.items.map(([id, n]) => `${n}× ${name(id)}`).join(', ')} onclick={() => give(k.items.map(([id, amount]) => ({ id, amount })))}>
					<Icon name={k.icon} class="size-3.5" /> {t(k.sv, k.en)}
				</button>
			{/each}
		</div>
	</div>

	<div class="border-t border-line pt-4 grid lg:grid-cols-2 gap-5">
		<div class="space-y-3">
			<div class="flex flex-wrap gap-1.5">
				{#each PAL_CATS as [id, sv, en]}
					<button class="px-2.5 py-1 rounded-md text-xs border {cat === id && !q ? 'bg-amber/10 text-amber-2 border-amber/30' : 'text-muted border-line hover:text-text'}" onclick={() => ((cat = id), (q = ''))}>{t(sv, en)}</button>
				{/each}
			</div>
			<input class="input" placeholder={t('Sök föremål…', 'Search items…')} bind:value={q} />
			<ul class="max-h-64 overflow-y-auto divide-y divide-line">
				{#each shown as x (x.id)}
					<li class="flex items-center justify-between gap-2 py-1.5 text-sm">
						<span class="min-w-0"><span class="text-text">{t(x.sv, x.en)}</span> <span class="mono text-xs text-dim">{x.id}</span></span>
						<span class="flex gap-1 shrink-0">
							{#each x.cat === 'armor' ? [1] : [1, 10, 100] as n}<button class="btn btn-sm" onclick={() => add(x.id, n)}>+{n}</button>{/each}
						</span>
					</li>
				{:else}
					<li class="py-2 text-sm text-muted">{t('Inget hittades – skriv ID:t nedan.', 'Nothing found – type the ID below.')}</li>
				{/each}
			</ul>
			<div class="flex gap-2">
				<input class="input mono" placeholder={t('Annat föremåls-ID', 'Other item ID')} bind:value={customId} />
				<input class="input !w-24" type="number" min="1" bind:value={customAmount} />
				<button class="btn" disabled={!customId.trim()} onclick={() => { add(customId.trim(), customAmount); customId = ''; }}><Icon name="plus" class="size-4" /></button>
			</div>
		</div>

		<div class="space-y-3">
			<div class="text-xs text-dim">{t('Att ge', 'To give')} ({cart.length})</div>
			{#if cart.length}
				<ul class="divide-y divide-line">
					{#each cart as x, i (x.id)}
						<li class="flex items-center justify-between gap-2 py-1.5 text-sm">
							<span class="min-w-0 truncate">{name(x.id)}</span>
							<span class="flex items-center gap-1 shrink-0">
								<input class="input !w-24 !py-1" type="number" min="1" bind:value={x.amount} />
								<button class="btn btn-sm" title={t('Ta bort', 'Remove')} onclick={() => cart.splice(i, 1)}><Icon name="x" class="size-3.5" /></button>
							</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-sm text-muted">{t('Välj föremål till vänster eller ta ett snabbpaket.', 'Pick items on the left or use a quick pack.')}</p>
			{/if}
			<button class="btn btn-primary w-full justify-center" disabled={busy || !ready || !target || !cart.length} onclick={() => give(cart.map((x) => ({ id: x.id, amount: x.amount })))}><Icon name="send" class="size-4" /> {t('Ge', 'Give')}</button>

			<div class="border-t border-line pt-4 space-y-2">
				<div class="text-xs text-dim">{t('Ge en Pal (Pal-ID, t.ex. WeaselDragon = Chillet)', 'Give a Pal (Pal ID, e.g. WeaselDragon = Chillet)')}</div>
				<div class="flex gap-2">
					<input class="input mono" placeholder="WeaselDragon" bind:value={palId} />
					<input class="input !w-20" type="number" min="1" max="80" title={t('Nivå', 'Level')} bind:value={palLevel} />
					<button class="btn" disabled={busy || !ready || !target || !palId.trim()} onclick={givePal}><Icon name="paw" class="size-4" /></button>
				</div>
			</div>
		</div>
	</div>
</section>
