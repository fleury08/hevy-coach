// [AI ASSISTED CODE]
// Minimal markdown → HTML for coach replies. Escapes first, then applies a small set of
// rules (headings, bold, inline code, fenced code, lists, tables). Enough for plan output
// without pulling in a markdown library.
function escapeHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function inline(s: string): string {
	return s
		.replace(/`([^`]+)`/g, (_m, c: string) => `<code>${c}</code>`)
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');
}

function isTableSep(line: string): boolean {
	return /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(line) && line.includes('-');
}

export function renderMarkdown(src: string): string {
	const lines = escapeHtml(src).split('\n');
	const out: string[] = [];
	let listType: 'ul' | 'ol' | null = null;
	let inCode = false;
	let table: string[][] | null = null;

	const closeList = () => {
		if (listType) {
			out.push(`</${listType}>`);
			listType = null;
		}
	};
	const flushTable = () => {
		if (!table) return;
		const [head, ...body] = table;
		out.push('<table><thead><tr>');
		for (const c of head) out.push(`<th>${inline(c.trim())}</th>`);
		out.push('</tr></thead><tbody>');
		for (const row of body) {
			out.push('<tr>');
			for (const c of row) out.push(`<td>${inline(c.trim())}</td>`);
			out.push('</tr>');
		}
		out.push('</tbody></table>');
		table = null;
	};

	for (const raw of lines) {
		const line = raw.replace(/\s+$/, '');

		if (line.trim().startsWith('```')) {
			closeList();
			flushTable();
			if (inCode) {
				out.push('</code></pre>');
				inCode = false;
			} else {
				out.push('<pre><code>');
				inCode = true;
			}
			continue;
		}
		if (inCode) {
			out.push(raw);
			continue;
		}

		// Pipe table rows.
		if (line.includes('|') && line.trim().startsWith('|')) {
			if (isTableSep(line)) continue;
			const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
			if (!table) table = [cells];
			else table.push(cells);
			continue;
		}
		flushTable();

		if (line.trim() === '') {
			closeList();
			continue;
		}
		if (/^---+$/.test(line.trim())) {
			closeList();
			out.push('<hr />');
			continue;
		}
		const heading = /^(#{1,3})\s+(.*)$/.exec(line.trim());
		if (heading) {
			closeList();
			const level = heading[1].length;
			out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
			continue;
		}
		const bullet = /^[-*]\s+(.*)$/.exec(line.trim());
		if (bullet) {
			if (listType !== 'ul') {
				closeList();
				out.push('<ul>');
				listType = 'ul';
			}
			out.push(`<li>${inline(bullet[1])}</li>`);
			continue;
		}
		const ordered = /^\d+[.)]\s+(.*)$/.exec(line.trim());
		if (ordered) {
			if (listType !== 'ol') {
				closeList();
				out.push('<ol>');
				listType = 'ol';
			}
			out.push(`<li>${inline(ordered[1])}</li>`);
			continue;
		}

		closeList();
		out.push(`<p>${inline(line)}</p>`);
	}

	closeList();
	flushTable();
	if (inCode) out.push('</code></pre>');
	return out.join('\n');
}
