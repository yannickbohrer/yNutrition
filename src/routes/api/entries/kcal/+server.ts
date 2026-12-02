import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { addKcalEntry, type NewKcalEntryInput } from '#lib/server/log.ts';
import { handle, readJson } from '#lib/server/http.ts';

/** Log calories only, without a food (see addKcalEntry). */
export const POST: RequestHandler = async (event) => {
	const b = await readJson<NewKcalEntryInput>(event);
	const entry = handle(() =>
		addKcalEntry({ kcal: Number(b.kcal), name: b.name, date: b.date, time: b.time })
	);
	return json(entry, { status: 201 });
};
