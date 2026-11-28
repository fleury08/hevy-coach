// [AI ASSISTED CODE]
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/lib/markdown.ts';

describe('renderMarkdown', () => {
	it('escapes HTML before formatting', () => {
		expect(renderMarkdown('<script>alert(1)</script>')).not.toContain('<script>');
	});

	it('renders headings, bold and inline code', () => {
		const out = renderMarkdown('## Week 5\n**Add a set** to chest, keep `RPE <= 8`.');
		expect(out).toContain('<h2>Week 5</h2>');
		expect(out).toContain('<strong>Add a set</strong>');
		expect(out).toContain('<code>RPE &lt;= 8</code>');
	});

	it('renders unordered and ordered lists', () => {
		const ul = renderMarkdown('- bench\n- rows');
		expect(ul).toContain('<ul>');
		expect(ul).toContain('<li>bench</li>');
		expect(ul).toContain('<li>rows</li>');
		const ol = renderMarkdown('1. warm up\n2. work sets');
		expect(ol).toContain('<ol>');
		expect(ol).toContain('<li>warm up</li>');
	});

	it('renders fenced code blocks', () => {
		const out = renderMarkdown('```\n82.5 x 8\n```');
		expect(out).toContain('<pre><code>');
		expect(out).toContain('82.5 x 8');
	});

	it('renders pipe tables', () => {
		const out = renderMarkdown('| lift | load |\n|---|---|\n| bench | 82.5 |');
		expect(out).toContain('<table>');
		expect(out).toContain('<th>lift</th>');
		expect(out).toContain('<td>82.5</td>');
	});

	it('closes an open list when a paragraph follows', () => {
		const out = renderMarkdown('- one\nsome prose');
		expect(out).toContain('</ul>');
		expect(out).toContain('<p>some prose</p>');
	});
});
