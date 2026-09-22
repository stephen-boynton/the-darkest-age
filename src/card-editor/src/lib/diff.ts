// Minimal LCS-based line diff used by the "View diff" link in the save
// toolbar: shows what changed since the card was last saved (or loaded).
export type DiffLine = { type: 'same' | 'added' | 'removed'; text: string };

export function diffLines(oldText: string, newText: string): DiffLine[] {
	const a = oldText === '' ? [] : oldText.split('\n');
	const b = newText === '' ? [] : newText.split('\n');

	// LCS table (fine for the small card documents this tool edits).
	const m = a.length;
	const n = b.length;
	const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
	for (let i = m - 1; i >= 0; i--) {
		for (let j = n - 1; j >= 0; j--) {
			dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
		}
	}

	const out: DiffLine[] = [];
	let i = 0;
	let j = 0;
	while (i < m && j < n) {
		if (a[i] === b[j]) {
			out.push({ type: 'same', text: a[i] });
			i++;
			j++;
		} else if (dp[i + 1][j] >= dp[i][j + 1]) {
			out.push({ type: 'removed', text: a[i] });
			i++;
		} else {
			out.push({ type: 'added', text: b[j] });
			j++;
		}
	}
	while (i < m) out.push({ type: 'removed', text: a[i++] });
	while (j < n) out.push({ type: 'added', text: b[j++] });
	return out;
}
