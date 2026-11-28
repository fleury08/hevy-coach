// [AI ASSISTED CODE]
import { describe, expect, it } from 'vitest';
import { addDays, estimate1rm, localDate, weekStart } from '../src/lib/server/dates.js';

describe('weekStart', () => {
	it('maps a Monday to itself', () => {
		expect(weekStart('2026-11-23')).toBe('2026-11-23');
	});
	it('maps a Sunday to the Monday that started its week', () => {
		// 2026-11-22 is a Sunday; its week began Mon 2026-11-16.
		expect(weekStart('2026-11-22')).toBe('2026-11-16');
	});
	it('maps mid-week to that Monday', () => {
		expect(weekStart('2026-11-25')).toBe('2026-11-23');
	});
});

describe('addDays', () => {
	it('crosses month boundaries', () => {
		expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
		expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
	});
});

describe('estimate1rm (Epley)', () => {
	it('computes weight * (1 + reps/30)', () => {
		expect(estimate1rm(100, 10)).toBeCloseTo(133.3, 1);
		expect(estimate1rm(100, 1)).toBeCloseTo(103.3, 1);
	});
	it('returns null for missing weight or reps', () => {
		expect(estimate1rm(null, 10)).toBeNull();
		expect(estimate1rm(100, null)).toBeNull();
		expect(estimate1rm(100, 0)).toBeNull();
	});
	it('refuses high reps where Epley diverges', () => {
		expect(estimate1rm(60, 21)).toBeNull();
		expect(estimate1rm(60, 20)).not.toBeNull();
	});
});

describe('localDate', () => {
	it('converts an instant into the zone calendar date', () => {
		// 23:30 UTC on the 26th is already the 27th in Prague (UTC+1/+2).
		expect(localDate('2026-11-26T23:30:00Z', 'UTC')).toBe('2026-11-26');
		expect(localDate('2026-11-26T23:30:00Z', 'Asia/Tokyo')).toBe('2026-11-27');
	});
	it('handles Hevy offset format', () => {
		expect(localDate('2026-11-26T07:21:04+00:00', 'UTC')).toBe('2026-11-26');
	});
});
