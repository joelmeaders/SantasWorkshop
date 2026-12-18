import { signal } from '@angular/core';
import { AlertController, ModalController } from '@santashop/core/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { Child } from '@santashop/models';
import { ChildRoster } from './child-roster';

describe('Family roster', () => {
	const child: Child = {
		id: 5, firstName: 'Holly', lastName: 'Jolly', dateOfBirth: new Date(2019, 2, 4), enabled: true,
	};
	const children = signal<Child[]>([]);
	const disabled = signal(false);
	const close = vi.fn();
	let roster: ChildRoster;

	beforeEach(() => {
		children.set([child]);
		disabled.set(false);
		close.mockReset();
		const create = async (): Promise<object> => ({ present: vi.fn(), onDidDismiss: close });
		TestBed.configureTestingModule({ providers: [
			{ provide: ModalController, useValue: { create } },
			{ provide: AlertController, useValue: { create } },
		] });
		roster = TestBed.runInInjectionContext(() => new ChildRoster(children, disabled, signal(true)));
	});

	it('appends a new sibling and replaces only the edited child', async () => {
		const sibling = { ...child, id: 6, firstName: 'Noah' };
		const edited = { ...child, firstName: 'Ada' };
		close.mockResolvedValueOnce({ role: 'add', data: sibling })
			.mockResolvedValueOnce({ role: 'edit', data: edited })
			.mockResolvedValueOnce({ role: 'cancel', data: child });
		await roster.edit();
		expect(children()).toEqual([child, sibling]);
		await roster.edit(child);
		await roster.edit(edited);
		expect(children()).toEqual([sibling, edited]);
	});

	it.each(['add', 'edit', 'confirm'])('drops a late %s after a change of family or while saving', async role => {
		close.mockResolvedValue({ role, data: child });
		const change = (): Promise<unknown> => role === 'confirm' ? roster.remove(5) : roster.edit();
		const pending = change();
		const next = [{ ...child, firstName: 'Next' }];
		children.set(next);
		await pending;
		const locked = change();
		disabled.set(true);
		await locked;
		expect(children()).toBe(next);
	});

	it.each(['backdrop', 'cancel', undefined, 'confirm'])('only removes an existing child after confirmation (%s)', async role => {
		close.mockResolvedValueOnce({ role });
		expect(await roster.remove(99)).toBe(false);
		expect(await roster.remove(5)).toBe(role === 'confirm');
		expect(children()).toEqual(role === 'confirm' ? [] : [child]);
		expect(close).toHaveBeenCalledOnce();
	});
});
