/** Typed client for the JSON API. */
import type {
	BarcodeResult,
	DaySummary,
	EntryDTO,
	FoodDTO,
	FoodSummary,
	OnlineSearchResult,
	PasskeyDTO,
	RecipeDTO,
	SearchSections,
	UserSettings,
	WeightDTO
} from './types';
import type { InsightsDTO } from './server/insights';
import type { WeightCursor, WeightPage } from './server/weights';
import type { NutrientKey } from './nutrients';
import type { Contribution } from './nutrition';

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

async function req<T>(
	method: string,
	url: string,
	body?: unknown,
	signal?: AbortSignal
): Promise<T> {
	const hasBody = method !== 'GET' && method !== 'HEAD';
	const res = await fetch(url, {
		method,
		// always JSON for mutations (SvelteKit's CSRF guard rejects body-less cross-origin-looking requests)
		headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
		body: hasBody ? JSON.stringify(body ?? {}) : undefined,
		credentials: 'same-origin',
		signal
	});
	if (res.status === 401 && typeof location !== 'undefined' && !url.startsWith('/api/auth/')) {
		location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search);
	}
	if (!res.ok) {
		let msg = res.statusText;
		try {
			msg = ((await res.json()) as { message?: string }).message ?? msg;
		} catch {
			/* ignore */
		}
		throw new ApiError(res.status, msg);
	}
	return (await res.json()) as T;
}

export interface DeletedRow {
	ok: true;
	row: Record<string, unknown> & { id: number };
}

export interface Suggestions {
	favorites: FoodSummary[];
	recent: FoodSummary[];
	frequent: FoodSummary[];
}

export interface Breakdown {
	from: string;
	to: string;
	nutrient: NutrientKey;
	total: number;
	items: Contribution[];
	entries: number;
	missing: number;
}

export const api = {
	day: (date: string) => req<DaySummary>('GET', `/api/days/${date}`),
	addEntry: (b: { foodId: number; amount: number; date: string; time: string }) =>
		req<EntryDTO>('POST', '/api/entries', b),
	addKcalEntry: (b: { kcal: number; name: string; date: string; time: string }) =>
		req<EntryDTO>('POST', '/api/entries/kcal', b),
	updateEntry: (id: number, b: { amount?: number; date?: string; time?: string; name?: string }) =>
		req<EntryDTO>('PATCH', `/api/entries/${id}`, b),
	deleteEntry: (id: number) => req<DeletedRow>('DELETE', `/api/entries/${id}`),
	restoreEntry: (row: DeletedRow['row']) => req<EntryDTO>('POST', '/api/entries/restore', { row }),
	copyEntries: (ids: number[], date: string, time: string | null = null) =>
		req<EntryDTO[]>('POST', '/api/entries/copy', { ids, date, time }),

	search: (q: string, signal?: AbortSignal) =>
		req<SearchSections>('GET', `/api/foods/search?q=${encodeURIComponent(q)}`, undefined, signal),
	suggestions: () => req<Suggestions>('GET', '/api/foods/suggestions'),
	online: (q: string, signal?: AbortSignal) =>
		req<OnlineSearchResult>(
			'GET',
			`/api/foods/online?q=${encodeURIComponent(q)}`,
			undefined,
			signal
		),
	barcode: (code: string) =>
		req<BarcodeResult>('GET', `/api/foods/barcode/${encodeURIComponent(code)}`),
	food: (id: number) => req<FoodDTO>('GET', `/api/foods/${id}`),
	createFood: (b: unknown) => req<FoodDTO>('POST', '/api/foods', b),
	updateFood: (id: number, b: unknown) => req<FoodDTO>('PUT', `/api/foods/${id}`, b),
	deleteFood: (id: number) => req<{ ok: true }>('DELETE', `/api/foods/${id}`),
	favorite: (id: number, on: boolean) =>
		req<{ ok: true }>('PUT', `/api/foods/${id}/favorite`, { on }),
	addPortion: (id: number, label: string, amount: number) =>
		req<FoodDTO>('POST', `/api/foods/${id}/portions`, { label, amount }),
	deletePortion: (id: number, pid: number) =>
		req<FoodDTO>('DELETE', `/api/foods/${id}/portions/${pid}`),

	recipes: () => req<FoodSummary[]>('GET', '/api/recipes'),
	recipe: (id: number) => req<RecipeDTO>('GET', `/api/recipes/${id}`),
	createRecipe: (b: unknown) => req<RecipeDTO>('POST', '/api/recipes', b),
	updateRecipe: (id: number, b: unknown) => req<RecipeDTO>('PUT', `/api/recipes/${id}`, b),
	deleteRecipe: (id: number) => req<{ ok: true }>('DELETE', `/api/recipes/${id}`),

	weightsPage: (cursor: WeightCursor | null = null, limit = 50) =>
		req<WeightPage>(
			'GET',
			cursor
				? `/api/weights?before=${cursor.date}&beforeId=${cursor.id}&limit=${limit}`
				: `/api/weights?limit=${limit}`
		),
	weightsBetween: (from: string, to: string) =>
		req<WeightDTO[]>('GET', `/api/weights?from=${from}&to=${to}`),
	addWeight: (b: { date: string; kg: number; note?: string }) =>
		req<WeightDTO>('POST', '/api/weights', b),
	deleteWeight: (id: number) => req<DeletedRow>('DELETE', `/api/weights/${id}`),
	restoreWeight: (row: DeletedRow['row']) =>
		req<WeightDTO>('POST', '/api/weights/restore', { row }),

	insights: (range: { from: string; to: string } | 'all', bucket: 'day' | 'month' = 'day') =>
		req<InsightsDTO>(
			'GET',
			range === 'all'
				? '/api/insights?scope=all'
				: `/api/insights?from=${range.from}&to=${range.to}&bucket=${bucket}`
		),
	breakdown: (range: { from: string; to: string } | 'all', nutrient: NutrientKey) =>
		req<Breakdown>(
			'GET',
			range === 'all'
				? `/api/insights/breakdown?scope=all&nutrient=${nutrient}`
				: `/api/insights/breakdown?from=${range.from}&to=${range.to}&nutrient=${nutrient}`
		),

	settings: (patch: Partial<UserSettings>) => req<UserSettings>('PATCH', '/api/settings', patch),
	importBackup: (data: unknown) =>
		req<{ ok: true; entries: number; weights: number; foods: number; recipes: number }>(
			'POST',
			'/api/import',
			data
		),

	passkeys: () => req<PasskeyDTO[]>('GET', '/api/passkeys'),
	renamePasskey: (id: string, name: string) =>
		req<{ ok: true }>('PATCH', `/api/passkeys/${encodeURIComponent(id)}`, { name }),
	deletePasskey: (id: string) =>
		req<{ ok: true }>('DELETE', `/api/passkeys/${encodeURIComponent(id)}`),

	auth: {
		registerOptions: (token?: string) =>
			req<unknown>('POST', '/api/auth/register/options', { token }),
		registerVerify: (response: unknown, name?: string) =>
			req<{ ok: true }>('POST', '/api/auth/register/verify', { response, name }),
		loginOptions: () => req<unknown>('POST', '/api/auth/login/options', {}),
		loginVerify: (response: unknown) =>
			req<{ ok: true }>('POST', '/api/auth/login/verify', { response }),
		logout: () => req<{ ok: true }>('POST', '/api/auth/logout', {})
	}
};
