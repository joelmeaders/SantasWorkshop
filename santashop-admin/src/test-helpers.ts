import { AlertController, LoadingController, ModalController } from '@santashop/core/ui';
import { Provider, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { AdminReadRepository, type AdminReadCollection } from './app/shared/services/admin-read-repository.service';
import { of } from 'rxjs';
import { vi, type Mock, type Mocked } from 'vitest';
import { FireRepoLite, FunctionsWrapper, PROGRAM_YEAR } from '@santashop/core/admin/firestore';

export function requireDefined<T>(value: T | null | undefined): T {
	if (value === null || value === undefined) {
		throw new Error('Expected a defined value in this test.');
	}
	return value;
}

export function createFireRepoLiteMock(): FireRepoLite {
	const collectionMock = {
		read: vi.fn().mockReturnValue(of(undefined)), readMany: vi.fn().mockReturnValue(of([])),
		add: vi.fn().mockReturnValue(of({})), addById: vi.fn().mockReturnValue(of({})),
		update: vi.fn().mockReturnValue(of({})), delete: vi.fn().mockReturnValue(of(undefined)),
	};
	return { collection: vi.fn().mockReturnValue(collectionMock), randomId: vi.fn().mockReturnValue('mock-random-id') } as unknown as FireRepoLite;
}

export function provideCallables(endpoints: Record<string, Mock>): Provider {
	return {
		provide: FunctionsWrapper,
		useValue: { ...endpoints, callableWrapper: (name: string): Mock => endpoints[name] },
	};
}

function createModalControllerMock(): ModalController {
	return {
		create: vi.fn().mockResolvedValue({ present: vi.fn().mockResolvedValue(undefined), dismiss: vi.fn().mockResolvedValue(undefined), onDidDismiss: vi.fn().mockResolvedValue({ data: null }) }),
		dismiss: vi.fn(), getTop: vi.fn(),
	} as unknown as ModalController;
}
export function provideModalControllerMock(): Provider { return { provide: ModalController, useFactory: createModalControllerMock }; }

function createAlertControllerMock(): AlertController {
	return { create: vi.fn().mockResolvedValue({ present: vi.fn().mockResolvedValue(undefined), dismiss: vi.fn().mockResolvedValue(undefined), onDidDismiss: vi.fn().mockResolvedValue({ role: 'cancel', data: null }) }) } as unknown as AlertController;
}
export function provideAlertControllerMock(): Provider { return { provide: AlertController, useFactory: createAlertControllerMock }; }

function createLoadingControllerMock(): LoadingController {
	return {
		create: vi.fn().mockResolvedValue({ present: vi.fn().mockResolvedValue(undefined), dismiss: vi.fn().mockResolvedValue(undefined) }),
		dismiss: vi.fn().mockResolvedValue(true), getTop: vi.fn().mockResolvedValue({}),
	} as unknown as LoadingController;
}
export function provideLoadingControllerMock(): Provider { return { provide: LoadingController, useFactory: createLoadingControllerMock }; }
export function createActivatedRouteMock(): Partial<ActivatedRoute> {
	return {
		snapshot: {
			params: {}, queryParams: {}, data: {}, url: [], fragment: null, outlet: 'primary', component: null,
			routeName: null, title: undefined, routeConfig: null, root: {} as never, parent: null, firstChild: null,
			children: [], pathFromRoot: [], paramMap: { get: () => null, has: () => false, getAll: () => [], keys: [] },
			queryParamMap: { get: () => null, has: () => false, getAll: () => [], keys: [] },
		} as never,
		params: of({}), queryParams: of({}), data: of({}),
	};
}

export function createScannerServiceMock(): object {
	return {
		setCurrentDevice: vi.fn(), selectInitialDevice: vi.fn(), scan: vi.fn(), stopScan: vi.fn(), onCamerasFound: vi.fn(), onDeviceSelectChange: vi.fn(),
		onDeviceChange: vi.fn().mockReturnValue({ subscribe: (): { unsubscribe: () => undefined } => ({ unsubscribe: (): undefined => undefined }) }),
		onHasPermission: vi.fn(), onScanError: vi.fn(), formatsEnabled: [],
		$deviceId: of(''), $availableDevices: of([]), $deviceToUse: of(undefined), $hasPermissions: of(false),
	};
}

export function provideProgramYearMock(programYear = 2025): Provider { return { provide: PROGRAM_YEAR, useValue: programYear }; }
export interface StatsPageFixture<Page, Stats> {
	component: Page;
	collection: Mocked<AdminReadCollection<Stats>>;
}

export function createStatsPage<Page, Stats>(
	page: Type<Page>,
	...providers: Provider[]
): StatsPageFixture<Page, Stats> {
	TestBed.configureTestingModule({
		providers: [
			page,
			provideProgramYearMock(2026),
			{ provide: AdminReadRepository, useFactory: createFireRepoLiteMock },
			...providers,
		],
	});
	const collection = vi.mocked(TestBed.inject(AdminReadRepository).collection<Stats>('stats'), true);
	return { component: TestBed.inject(page), collection };
}
