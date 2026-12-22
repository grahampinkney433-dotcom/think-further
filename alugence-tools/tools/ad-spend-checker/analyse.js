/**
 * Ad spend calculations. Runs in the browser; costs never leave the device.
 */
export function analyse(rows, fileTotals, multipliers = {}) {
	// rows: [{ term, cost, conversions, aio: true | false | null }]
	// fileTotals: { cost, conversions } after exclusions; conversions is null if the column is missing
	const { test = 1.5, review = 2 } = multipliers;
	const known = rows.filter((r) => r.aio !== null);
	const sum = (list) => list.reduce((t, r) => t + r.cost, 0);
	const checkedCost = sum(known);
	const exposedCost = sum(known.filter((r) => r.aio));
	const avgCpa = fileTotals.conversions > 0 ? fileTotals.cost / fileTotals.conversions : null;

	const label = (r) => {
		if (r.aio === null) return 'unknown';
		if (!r.aio) return 'no_ai_overview';
		if (avgCpa === null) return 'exposed';
		if (r.conversions > 0) {
			const cpa = r.cost / r.conversions;
			if (cpa <= avgCpa) return 'protect';
			return cpa > avgCpa * test ? 'test' : 'watch';
		}
		return r.cost >= avgCpa * review ? 'review_first' : 'watch';
	};

	return {
		exposurePct: checkedCost > 0 ? (100 * exposedCost) / checkedCost : null,
		coveragePct: fileTotals.cost > 0 ? (100 * checkedCost) / fileTotals.cost : null,
		exposedCost,
		checkedCost,
		avgCpa,
		rows: rows.map((r) => ({ ...r, label: label(r) })),
	};
}

/** Fewer than 80% of lookups succeeded. */
export const isPartial = (rows) => rows.length > 0 && rows.filter((r) => r.aio !== null).length / rows.length < 0.8;

/** Build CSV text that spreadsheets won't run as formulas. */
export function toCsv(rows) {
	const cell = (value) => {
		let text = value === null || value === undefined ? '' : String(value);
		if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
		return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
	};
	return '\ufeff' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
