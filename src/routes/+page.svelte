<script lang="ts">
	import { goto } from '$app/navigation';
	import Ring from '#lib/components/Ring.svelte';
	import EntryRow from '#lib/components/EntryRow.svelte';
	import NutrientTable from '#lib/components/NutrientTable.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import AddPanel from '#lib/components/AddPanel.svelte';
	import { api } from '#lib/api.ts';
	import { scrollIndicator } from '#lib/scroll.ts';
	import { app } from '#lib/stores/app.svelte.ts';
	import { bumpData, dataVersion, openAddSheet, toast } from '#lib/stores/ui.svelte.ts';
	import { editEntry, entryName, logFood } from '#lib/logging.ts';
	import { viewport } from '#lib/stores/viewport.svelte.ts';
	import { fmt, fmtDate, t } from '#lib/i18n/index.svelte.ts';
	import { addDays } from '#lib/dates.ts';
	import { KJ_PER_KCAL } from '#lib/nutrition.ts';
	import { HEADLINE_KEYS, type NutrientKey } from '#lib/nutrients.ts';
	import type { DaySummary, EntryDTO, FoodDTO, FoodSummary } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// writable derived: follows navigation, can be overwritten by local refreshes
	let day = $derived<DaySummary>(data.day);
	let showAll = $state(false);
	/** the ring centre shows what's left (default) or what's been eaten; tapping switches */
	let showEaten = $state(false);

	// refresh when log data changes elsewhere (add sheet, picker)
	let seenVersion = dataVersion.v;
	$effect(() => {
		const v = dataVersion.v;
		if (v !== seenVersion) {
			seenVersion = v;
			refresh();
		}
	});

	async function refresh() {
		try {
			day = await api.day(day.date);
		} catch {
			/* ignore */
		}
	}

	const date = $derived(day.date);
	const isToday = $derived(date === app.today);
	const title = $derived(
		isToday
			? t('day.today')
			: date === addDays(app.today, -1)
				? t('day.yesterday')
				: date === addDays(app.today, 1)
					? t('day.tomorrow')
					: fmtDate(date, { weekday: 'long' })
	);
	const subtitle = $derived(
		fmtDate(date, {
			weekday: isToday ? 'long' : undefined,
			day: 'numeric',
			month: 'long',
			year: 'numeric'
		})
	);

	const targets = $derived(app.settings.targets);
	const kcal = $derived(day.totals.energy_kcal ?? 0);
	const remaining = $derived(targets.energy_kcal - kcal);
	const unit = $derived(app.settings.energyUnit);
	const e = (k: number) => (unit === 'kJ' ? k * KJ_PER_KCAL : k);
	const macroColor: Record<string, string> = {
		protein: 'var(--protein)',
		carbs: 'var(--carbs)',
		fat: 'var(--fat)',
		fiber: 'var(--fiber)'
	};
	// the nutrient table shows the fibre goal like the extra targets
	const tableTargets = $derived({ ...targets.extra, fiber: { min: targets.fiber, max: null } });

	const coreMissing = $derived(
		(['energy_kcal', 'protein', 'carbs', 'fat'] as NutrientKey[])
			.map((k) => ({ k, n: day.missing[k] ?? 0 }))
			.filter((x) => x.n > 0)
	);

	function go(d: string) {
		goto(d === app.today ? '/' : `/?date=${d}`, { reset: false });
	}

	function openAdd() {
		// iOS only opens the keyboard for focus() inside the tap handler → focus a proxy now
		document.getElementById('focus-proxy')?.focus();
		openAddSheet(date);
	}

	// iPad landscape: the add panel sits next to the log instead of in a sheet
	const addTitle = $derived(
		isToday
			? t('add.title')
			: t('add.addTo', { date: fmtDate(date, { day: 'numeric', month: 'short' }) })
	);
	async function inlineSelect(f: FoodSummary | FoodDTO) {
		await logFood('portions' in f ? f : f.id, date);
	}

	async function onDelete(entry: EntryDTO) {
		day = { ...day, entries: day.entries.filter((x) => x.id !== entry.id) };
		try {
			const { row } = await api.deleteEntry(entry.id);
			await refresh();
			toast(t('day.deletedEntry', { name: entryName(entry) }), {
				action: {
					label: t('app.undo'),
					run: async () => {
						await api.restoreEntry(row);
						bumpData();
					}
				}
			});
		} catch {
			await refresh();
		}
	}

	async function onEdit(entry: EntryDTO) {
		await editEntry(entry);
	}

	async function onCopy(entry: EntryDTO) {
		await api.copyEntries([entry.id], app.today);
		toast(t('day.copied'));
	}

	// horizontal swipe on the header switches days
	let sx = 0,
		sy = 0;
	function hdrDown(ev: PointerEvent) {
		sx = ev.clientX;
		sy = ev.clientY;
	}
	function hdrUp(ev: PointerEvent) {
		const dx = ev.clientX - sx;
		if (Math.abs(dx) > 70 && Math.abs(ev.clientY - sy) < 40) go(addDays(date, dx < 0 ? 1 : -1));
	}

	let dateInput: HTMLInputElement | undefined = $state();
	function pickDate() {
		if (!dateInput) return;
		if ('showPicker' in dateInput) {
			try {
				dateInput.showPicker();
				return;
			} catch {
				/* fall back */
			}
		}
		dateInput.focus();
		dateInput.click();
	}
</script>

<svelte:head><title>{title} · Nutrition</title></svelte:head>

<main class="page day-page">
	<div class="day-main pane-scroll" {@attach scrollIndicator}>
		<div class="nav-row">
			<button
				class="nav-btn"
				onclick={() => go(addDays(date, -1))}
				aria-label={t('day.prev')}
				data-testid="prev-day"
			>
				<Icon name="chevronLeft" />
			</button>
			<div class="nav-center">
				{#if !isToday}
					<button class="nav-btn today-btn" onclick={() => go(app.today)}>{t('day.goToday')}</button
					>
				{/if}
			</div>
			<div class="nav-right">
				<span class="date-wrap">
					<button class="nav-btn" onclick={pickDate} aria-label={t('day.pickDate')}
						><Icon name="calendar" /></button
					>
					<input
						bind:this={dateInput}
						class="date-input"
						type="date"
						value={date}
						onchange={(ev) => ev.currentTarget.value && go(ev.currentTarget.value)}
						aria-label={t('day.pickDate')}
						tabindex="-1"
					/>
				</span>
				<button
					class="nav-btn"
					onclick={() => go(addDays(date, 1))}
					aria-label={t('day.next')}
					data-testid="next-day"
				>
					<Icon name="chevronRight" />
				</button>
			</div>
		</div>

		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<header class="day-header" onpointerdown={hdrDown} onpointerup={hdrUp}>
			<h1 class="large-title" data-testid="day-title">{title}</h1>
			<p class="subtitle">{subtitle}</p>
		</header>

		<section class="summary" aria-label={t('day.nutrients')}>
			<button
				type="button"
				class="ring-toggle"
				aria-pressed={showEaten}
				aria-label="{t('a11y.ring', {
					label: t('macros.energy_kcal'),
					value: fmt(e(kcal)),
					target: fmt(e(targets.energy_kcal))
				})}. {t('day.toggleEaten')}"
				onclick={() => (showEaten = !showEaten)}
				data-testid="kcal-toggle"
			>
				<Ring
					value={kcal}
					target={targets.energy_kcal}
					color="var(--kcal)"
					size={148}
					width={14}
					label={t('a11y.ring', {
						label: t('macros.energy_kcal'),
						value: fmt(e(kcal)),
						target: fmt(e(targets.energy_kcal))
					})}
				>
					{#if showEaten}
						<span class="remain tabular" class:over={remaining < 0}>{fmt(e(kcal))}</span>
						<span class="remain-label" class:over={remaining < 0}
							>{t('day.ofTarget', { target: `${fmt(e(targets.energy_kcal))} ${unit}` })}</span
						>
					{:else}
						<span class="remain tabular" class:over={remaining < 0} data-testid="kcal-remaining"
							>{fmt(e(Math.abs(remaining)))}</span
						>
						<span class="remain-label" class:over={remaining < 0}
							>{unit} {remaining < 0 ? t('day.over') : t('day.remaining')}</span
						>
					{/if}
				</Ring>
			</button>
			<div class="summary-side">
				<div class="kcal-line tabular">
					<strong>{fmt(e(kcal))}</strong> / {fmt(e(targets.energy_kcal))}
					{unit}
					{#if app.settings.showKj && unit === 'kcal'}<span class="kj"
							>· {fmt(kcal * KJ_PER_KCAL)} kJ</span
						>{/if}
				</div>
				{#each HEADLINE_KEYS as k (k)}
					{@const v = day.totals[k] ?? 0}
					{@const tgt = targets[k]}
					{@const goal = k === 'fiber'}
					<div class="macro-row" data-testid="macro-{k}">
						<Ring
							value={v}
							target={tgt}
							color={macroColor[k]}
							{goal}
							size={34}
							width={5}
							label={t('a11y.ring', { label: t(`macros.${k}`), value: fmt(v), target: fmt(tgt) })}
						/>
						<div class="macro-text">
							<span class="m-name">{t(`macros.${k}`)}</span>
							<span class="m-val tabular" class:over={!goal && v > tgt * 1.05}
								>{fmt(v)} / {fmt(tgt)} g</span
							>
						</div>
					</div>
				{/each}
			</div>
		</section>

		{#if coreMissing.length}
			<p class="incomplete" data-testid="incomplete-hint">
				<Icon name="warn" size={15} />
				{coreMissing
					.map((m) =>
						m.n === 1
							? t('day.incompleteHintOne', { nutrient: t(`nutrient.${m.k}`) })
							: t('day.incompleteHint', { n: m.n, nutrient: t(`nutrient.${m.k}`) })
					)
					.join(' ')}
			</p>
		{/if}

		{#if day.entries.length}
			<ul class="group timeline" data-testid="timeline">
				{#each day.entries as entry (entry.id)}
					<EntryRow
						{entry}
						onedit={onEdit}
						ondelete={onDelete}
						oncopy={isToday ? undefined : onCopy}
						copyLabel={t('day.copyToToday')}
					/>
				{/each}
			</ul>
			<p class="section-footer">
				{t(viewport.mouse && !viewport.touch ? 'day.hoverHint' : 'day.swipeHint')}
			</p>
		{:else}
			<div class="empty-card">
				<p class="empty-title">{t('day.empty')}</p>
				<p class="hint">{t('day.emptyHint')}</p>
			</div>
		{/if}

		<div class="group links">
			<a class="row" href="/copy?to={date}" data-testid="copy-entries-link">
				<Icon name="copy" />
				<span class="grow">{t('day.copyEntries')}</span>
				<span class="chev"><Icon name="chevronRight" size={16} /></span>
			</a>
			{#if !viewport.ultra}
				<button class="row" onclick={() => (showAll = !showAll)} aria-expanded={showAll}>
					<Icon name="info" />
					<span class="grow">{t('day.showAll')}</span>
					<span class="chev" style:transform={showAll ? 'rotate(90deg)' : undefined}
						><Icon name="chevronRight" size={16} /></span
					>
				</button>
			{/if}
		</div>
		{#if showAll && !viewport.ultra}
			<h2 class="visually-hidden">{t('day.nutrients')}</h2>
			<NutrientTable
				nutrients={day.totals}
				missing={day.missing}
				count={day.count}
				targets={tableTargets}
			/>
		{/if}
	</div>
	{#if viewport.ultra}
		<aside
			class="day-nutrients pane-scroll"
			{@attach scrollIndicator}
			aria-label={t('day.nutrients')}
			data-testid="nutrients-pane"
		>
			<h2 class="add-title">{t('day.nutrients')}</h2>
			{#if day.entries.length}
				<NutrientTable
					nutrients={day.totals}
					missing={day.missing}
					count={day.count}
					targets={tableTargets}
				/>
			{:else}
				<p class="empty">{t('day.empty')}</p>
			{/if}
		</aside>
	{/if}
	{#if viewport.wide}
		<aside
			class="day-add pane-scroll"
			{@attach scrollIndicator}
			aria-label={addTitle}
			data-testid="inline-add"
		>
			<h2 class="add-title">{addTitle}</h2>
			<AddPanel onselect={inlineSelect} {date} inputId="inline-search" />
		</aside>
	{/if}
</main>

<button class="fab" onclick={openAdd} aria-label={t('day.addFood')} data-testid="fab-add">
	<Icon name="plus" size={30} stroke={2.6} />
</button>

<style>
	.nav-row {
		margin: 0 -8px;
	}
	.nav-center {
		flex: 1;
		text-align: center;
	}
	.nav-right {
		display: flex;
		align-items: center;
	}
	.today-btn {
		font-size: 15px;
	}
	.date-wrap {
		position: relative;
	}
	.date-input {
		position: absolute;
		inset: 0;
		opacity: 0;
		pointer-events: none;
		width: 100%;
	}
	.day-header {
		touch-action: pan-y;
	}
	.day-header .large-title {
		margin-bottom: 0;
	}
	.subtitle {
		margin: 0 0 14px;
		color: var(--label-2);
		font-size: 15px;
	}
	.summary {
		display: flex;
		align-items: center;
		gap: 18px;
		background: var(--bg-elev);
		border-radius: var(--radius-lg);
		padding: 16px;
	}
	.ring-toggle {
		flex: none;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		border-radius: 50%;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
	.ring-toggle:active {
		opacity: 0.7;
	}
	.remain {
		font-family: var(--font-rounded);
		font-size: 30px;
		font-weight: 700;
		line-height: 1.05;
	}
	.remain-label {
		font-size: 12px;
		color: var(--label-2);
		max-width: 90px;
	}
	.remain.over,
	.remain-label.over {
		color: var(--over-text);
	}
	.summary-side {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 9px;
	}
	.kcal-line {
		font-size: 15px;
		color: var(--label-2);
	}
	.kcal-line strong {
		color: var(--label);
		font-size: 17px;
	}
	.kj {
		font-size: 13px;
	}
	.macro-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.macro-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.m-name {
		font-size: 13px;
		color: var(--label-2);
	}
	.m-val {
		font-size: 15px;
		font-weight: 600;
		white-space: nowrap;
	}
	.m-val.over {
		color: var(--over-text);
	}
	.incomplete {
		display: flex;
		gap: 6px;
		align-items: flex-start;
		font-size: 13px;
		color: var(--warning);
		margin: 10px 4px 0;
	}
	.timeline {
		margin-top: 18px;
	}
	.empty-card {
		margin-top: 18px;
		background: var(--bg-elev);
		border-radius: var(--radius);
		padding: 28px 16px;
		text-align: center;
	}
	.empty-title {
		margin: 0 0 4px;
		font-weight: 600;
	}
	.empty-card .hint {
		margin: 0;
	}
	.links {
		margin-top: 24px;
	}
	.links .row {
		color: var(--tint);
	}
	.links .row .grow {
		color: var(--label);
	}
	.chev {
		transition: transform 0.2s;
		display: inline-flex;
	}
	.fab {
		position: fixed;
		right: calc(20px + var(--safe-right));
		bottom: calc(var(--tabbar-h) + var(--safe-bottom) + 18px);
		z-index: 60;
		width: 60px;
		height: 60px;
		border-radius: 30px;
		border: 0;
		background: var(--tint);
		color: #fff;
		display: grid;
		place-items: center;
		box-shadow:
			0 6px 16px color-mix(in srgb, var(--tint) 40%, transparent),
			0 2px 6px rgba(0, 0, 0, 0.18);
		transition: transform 0.15s;
	}
	.fab:active {
		transform: scale(0.92);
	}

	/* ---------- iPad portrait ---------- */
	.day-main {
		container-type: inline-size;
		min-width: 0;
	}
	@media (min-width: 640px) and (min-height: 560px), (min-width: 1000px) {
		.fab {
			right: calc(max(0px, (100vw - var(--page-max)) / 2) + var(--gutter) + var(--safe-right));
			bottom: calc(var(--tabbar-h) + var(--safe-bottom) + 6px);
			width: 64px;
			height: 64px;
			border-radius: 32px;
		}
	}
	/* summary card: when there's room, the macros sit in tiles under the kcal line */
	@container (min-width: 600px) {
		.summary {
			gap: 28px;
			padding: 22px 26px;
		}
		.summary-side {
			display: grid;
			grid-template-columns: repeat(2, 1fr);
			gap: 14px 18px;
		}
		.kcal-line {
			grid-column: 1 / -1;
			font-size: 17px;
		}
		.kcal-line strong {
			font-size: 22px;
		}
		.macro-row {
			background: var(--bg-elev-2);
			border-radius: var(--radius);
			padding: 10px 12px;
		}
		.m-val {
			font-size: 17px;
		}
	}
	@container (min-width: 820px) {
		.summary-side {
			grid-template-columns: repeat(4, 1fr);
		}
	}

	/* ---------- iPad landscape: log | add panel ---------- */
	@media (min-width: 900px) and (min-height: 560px) and (orientation: landscape),
		(min-width: 1000px) and (orientation: landscape) {
		/* the window never scrolls here: the page is exactly one viewport tall and each column
		   scrolls on its own, so there is never a page scrollbar next to the add panel's */
		:global(html:has(main.day-page)) {
			overflow: hidden;
			scrollbar-gutter: auto;
		}
		main.day-page {
			--page-max: 1280px;
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
			gap: 28px;
			height: 100dvh;
			padding-top: 0;
			padding-bottom: 0;
		}
		.fab {
			display: none;
		}
		.day-main,
		.day-add {
			min-height: 0;
			overflow-y: auto;
			overscroll-behavior: contain;
			/* 8 px of slack on each side: the day arrows hang 8 px out for optical alignment and
			   focus rings need room, so nothing makes the pane scroll sideways */
			margin-inline: -8px;
			padding-inline: 8px;
		}
		.day-main {
			padding-top: calc(var(--safe-top) + 8px);
			padding-bottom: 64px;
		}
		.day-add {
			padding-top: calc(var(--safe-top) + 12px);
			padding-bottom: 24px;
		}
		.add-title {
			font-size: 22px;
			font-weight: 700;
			margin: 4px 0 10px;
		}
	}

	/* ---------- ultra: log | all nutrients | add panel ---------- */
	@media (min-width: 1800px) and (orientation: landscape) {
		main.day-page {
			--page-max: none;
			grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(340px, 420px);
		}
		.day-nutrients {
			container: nutrients / inline-size;
			min-height: 0;
			overflow-y: auto;
			overscroll-behavior: contain;
			margin-inline: -8px;
			padding: calc(var(--safe-top) + 12px) 8px 24px;
		}
		.day-nutrients :global(.nt-group:first-child .section-header) {
			margin-top: 14px;
		}
	}
	/* ultrawide: the log stops growing (names drift away from their kcal); nutrients take the rest */
	@media (min-width: 2560px) and (orientation: landscape) {
		main.day-page {
			grid-template-columns: minmax(0, 960px) minmax(0, 1fr) 420px;
		}
	}
</style>
