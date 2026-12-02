<script lang="ts">
	/**
	 * Log calories only, without a food: for days or meals that weren't tracked item by item.
	 * Opened via `openKcalSheet(date, entry?)`; with an entry it edits that entry.
	 * Protein, carbs and fat of such an entry stay unknown (never 0), see addKcalEntry.
	 */
	import Sheet from './Sheet.svelte';
	import { api } from '#lib/api.ts';
	import { app } from '#lib/stores/app.svelte.ts';
	import { bumpData, closeKcalSheet, kcalSheet, toast } from '#lib/stores/ui.svelte.ts';
	import { KJ_PER_KCAL } from '#lib/nutrition.ts';
	import { fmt, t } from '#lib/i18n/index.svelte.ts';
	import { nowTimeLocal } from '#lib/dates.ts';

	const open = $derived(kcalSheet.date !== null);
	const editing = $derived(kcalSheet.entry);
	const unit = $derived(app.settings.energyUnit);
	const title = $derived(editing ? t('kcalEntry.editTitle') : t('kcalEntry.title'));

	let value = $state('');
	let name = $state('');
	let time = $state('12:00');
	let date = $state('');
	let saving = $state(false);
	let consumedKcal = $state<number | null>(null);

	// initialise whenever the sheet opens (or switches to another entry)
	let lastKey: string | null = null;
	$effect(() => {
		const key =
			kcalSheet.date === null ? null : `${kcalSheet.date}:${kcalSheet.entry?.id ?? 'new'}`;
		if (key === lastKey) return;
		lastKey = key;
		if (key === null) return;
		const e = kcalSheet.entry;
		const energy = e ? (unit === 'kJ' ? e.amount * KJ_PER_KCAL : e.amount) : null;
		value = energy === null ? '' : String(Math.round(energy));
		name = e?.name ?? '';
		time = e?.time ?? nowTimeLocal();
		date = kcalSheet.date!;
		saving = false;
		loadDay(date, e?.amount ?? 0);
	});

	async function loadDay(d: string, exclude: number) {
		consumedKcal = null;
		try {
			const day = await api.day(d);
			consumedKcal = (day.totals.energy_kcal ?? 0) - exclude;
		} catch {
			consumedKcal = null;
		}
	}

	/** The typed value in kcal (the input is in the user's energy unit), or null. */
	const kcal = $derived.by(() => {
		const s = value
			.trim()
			.replace(/[’'\s]/g, '')
			.replace(',', '.');
		if (!s) return null;
		const n = Number(s);
		if (!Number.isFinite(n) || n <= 0) return null;
		const k = Math.round((unit === 'kJ' ? n / KJ_PER_KCAL : n) * 10) / 10;
		return k > 0 && k <= 20000 ? k : null;
	});
	const invalid = $derived(value.trim() !== '' && kcal === null);
	const target = $derived(app.settings.targets.energy_kcal);
	// the remaining budget only means something for the day the sheet opened with
	const after = $derived(
		consumedKcal !== null && kcal !== null && date === kcalSheet.date
			? target - consumedKcal - kcal
			: null
	);
	const show = (k: number) => fmt(unit === 'kJ' ? k * KJ_PER_KCAL : k);

	async function save() {
		if (kcal === null || saving || !time || !date) return;
		saving = true;
		try {
			const label = name.trim();
			if (editing) {
				await api.updateEntry(editing.id, { amount: kcal, name: label, date, time });
			} else {
				await api.addKcalEntry({ kcal, name: label, date, time });
				toast(t('kcalEntry.added', { energy: `${show(kcal)} ${unit}` }));
			}
			bumpData();
			closeKcalSheet();
		} catch {
			toast(t('kcalEntry.error'));
			saving = false;
		}
	}
</script>

<Sheet {open} onclose={closeKcalSheet} label={title}>
	{#snippet header()}
		<h2 class="title">{title}</h2>
	{/snippet}

	{#if open}
		<form
			class="kcal-form"
			onsubmit={(e) => {
				e.preventDefault();
				save();
			}}
			data-testid="kcal-sheet"
		>
			<label class="amount" class:invalid>
				<span class="visually-hidden">{t('kcalEntry.amountLabel', { unit })}</span>
				<input
					class="amount-input tabular"
					bind:value
					type="text"
					inputmode="decimal"
					enterkeyhint="done"
					autocomplete="off"
					placeholder="0"
					aria-invalid={invalid}
					data-testid="kcal-input"
				/>
				<span class="unit" aria-hidden="true">{unit}</span>
			</label>
			<p class="after" class:over={after !== null && after < 0} aria-live="polite">
				{#if invalid}
					{t('kcalEntry.invalid', { max: `${show(20000)} ${unit}` })}
				{:else if after !== null}
					{after >= 0
						? t('picker.leftAfter', { kcal: `${show(after)} ${unit}` })
						: t('picker.overAfter', { kcal: `${show(-after)} ${unit}` })}
				{:else}
					&nbsp;
				{/if}
			</p>

			<ul class="group fields">
				<li class="row">
					<label for="kcal-name">{t('kcalEntry.name')}</label>
					<input
						id="kcal-name"
						class="grow"
						type="text"
						bind:value={name}
						maxlength="100"
						autocomplete="off"
						enterkeyhint="done"
						placeholder={t('kcalEntry.namePlaceholder')}
					/>
				</li>
				<li class="row">
					<label class="grow" for="kcal-time">{t('picker.time')}</label>
					<input id="kcal-time" type="time" bind:value={time} required />
				</li>
				{#if editing}
					<li class="row">
						<label class="grow" for="kcal-date">{t('picker.date')}</label>
						<input id="kcal-date" type="date" bind:value={date} required />
					</li>
				{/if}
			</ul>
			<p class="section-footer">{t('kcalEntry.footer')}</p>

			<div class="actions">
				<button
					class="btn"
					type="submit"
					disabled={kcal === null || saving}
					data-testid="kcal-save"
				>
					{editing ? t('picker.saveButton') : t('picker.logButton')}
				</button>
			</div>
		</form>
	{/if}
</Sheet>

<style>
	.title {
		font-size: 20px;
		line-height: 1.2;
		font-weight: 600;
		margin: 0;
		padding-bottom: 8px;
	}
	.amount {
		display: flex;
		align-items: baseline;
		justify-content: center;
		gap: 6px;
		margin: 8px 0 0;
		padding: 6px 12px;
		border-radius: 12px;
		background: var(--bg-elev);
	}
	.amount:focus-within {
		outline: 2px solid var(--tint);
		outline-offset: 2px;
	}
	.amount.invalid:focus-within {
		outline-color: var(--danger);
	}
	.amount-input {
		font-family: var(--font-rounded);
		font-size: 44px;
		line-height: 52px;
		font-weight: 700;
		background: none;
		border: 0;
		outline: none;
		padding: 0;
		/* wide enough for "20 000"; the unit sits right after the number */
		width: 6ch;
		text-align: right;
		color: var(--label);
	}
	.amount-input::placeholder {
		color: var(--label-3);
	}
	.unit {
		font-size: 22px;
		font-weight: 600;
		color: var(--label-2);
		min-width: 6ch;
	}
	.after {
		margin: 8px 0 0;
		min-height: 20px;
		font-size: 14px;
		text-align: center;
		color: var(--label-2);
	}
	.after.over,
	.amount.invalid ~ .after {
		color: var(--over-text);
		font-weight: 500;
	}
	.fields {
		margin-top: 16px;
	}
	.fields label {
		flex: none;
	}
	.fields input {
		text-align: right;
		background: var(--fill);
		border-radius: 8px;
		border: 0;
		padding: 6px 10px;
		min-height: 36px;
		min-width: 0;
	}
	.actions {
		margin-top: 16px;
		display: flex;
		flex-direction: column;
		align-items: center;
	}
</style>
