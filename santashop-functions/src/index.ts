import {
	onDocumentCreated,
	onDocumentWritten,
} from 'firebase-functions/v2/firestore';
import {
	HttpsError, onCall, onRequest, type CallableFunction, type CallableOptions, type CallableRequest,
} from 'firebase-functions/v2/https';
import { RESET_VALUE, setGlobalOptions } from 'firebase-functions/v2/options';
import { onSchedule, type ScheduleFunction } from 'firebase-functions/v2/scheduler';
import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import { FUNCTION_REGION } from './utility/function-region';
import {
	observeCallableHandler,
	observeDocumentHandler,
	observeScheduledHandler,
} from './utility/observability';
import {
	SCHEDULED_CHECKIN_STATS,
	SCHEDULED_DATETIME_SLOT_COUNTERS,
	SCHEDULED_FIRESTORE_BACKUP,
	SCHEDULED_REGISTRATION_STATS,
	SCHEDULED_USER_STATS,
	SHOP_TIME_ZONE,
	SIGNUP_MIN_INSTANCES,
	EVENT_MIN_INSTANCES,
	FUNCTIONS_SERVICE_ACCOUNT,
} from './utility/runtime-config';
import { publicParametersGatewayHandler } from './fn/publicParametersGateway';

/**
 * App Check is enforced in deployed environments but relaxed when running
 * under the Firebase emulator (`FUNCTIONS_EMULATOR === 'true'`). This allows
 * end-to-end tests to exercise these callables against the emulators without a
 * valid App Check token, while production and other deployed environments keep
 * enforcement enabled.
 */
const RUNNING_IN_FUNCTIONS_EMULATOR = process.env['FUNCTIONS_EMULATOR'] === 'true';

function configIdentity(role: 'reader' | 'publisher'): { serviceAccount?: string } {
	if (RUNNING_IN_FUNCTIONS_EMULATOR) return {};
	const project = process.env['GCLOUD_PROJECT'] ?? process.env['GCP_PROJECT'];
	const override = process.env[`SANTASHOP_REMOTE_CONFIG_${role.toUpperCase()}_SERVICE_ACCOUNT`];
	return { serviceAccount: override ?? `remote-config-${role}@${project}.iam.gserviceaccount.com` };
}

const REMOTE_CONFIG_READER_IDENTITY = configIdentity('reader');
const REMOTE_CONFIG_PUBLISHER_IDENTITY = configIdentity('publisher');
const SEND_EMAILS_FROM_FUNCTIONS_EMULATOR = process.env['SANTASHOP_SEND_EMAILS_FROM_EMULATOR'] === 'true';
const ENFORCE_APP_CHECK = !RUNNING_IN_FUNCTIONS_EMULATOR;
const DEPLOYED_SIGNUP_MIN_INSTANCES = RUNNING_IN_FUNCTIONS_EMULATOR ? 0 : SIGNUP_MIN_INSTANCES;
const DEPLOYED_EVENT_MIN_INSTANCES = RUNNING_IN_FUNCTIONS_EMULATOR ? 0 : EVENT_MIN_INSTANCES;
const MANAGED_RESOURCE_LABELS: Record<string, string> = {
	'santashop-resource-revision': '2026-09-01',
};

const STANDARD_CUSTOMER_OPTIONS = {
	enforceAppCheck: ENFORCE_APP_CHECK,
	memory: '256MiB' as const,
	cpu: 1 as const,
	concurrency: 10,
	maxInstances: 5,
	minInstances: 0,
	timeoutSeconds: 60,
};
const SIGNUP_DRAFT_OPTIONS = {
	...STANDARD_CUSTOMER_OPTIONS,
	concurrency: 20,
	maxInstances: 10,
	timeoutSeconds: 30,
};
const NEW_ACCOUNT_OPTIONS = {
	...STANDARD_CUSTOMER_OPTIONS,
	memory: '512MiB' as const,
	maxInstances: 10,
	minInstances: DEPLOYED_SIGNUP_MIN_INSTANCES,
};
const SIGNUP_COMPLETION_OPTIONS = {
	...NEW_ACCOUNT_OPTIONS, ...REMOTE_CONFIG_READER_IDENTITY, concurrency: 20,
};
const EVENT_HOT_PATH_OPTIONS = {
	...STANDARD_CUSTOMER_OPTIONS,
	concurrency: 20,
	minInstances: DEPLOYED_EVENT_MIN_INSTANCES,
	timeoutSeconds: 30,
};
const EVENT_STANDARD_OPTIONS = {
	...STANDARD_CUSTOMER_OPTIONS,
	maxInstances: 3,
	timeoutSeconds: 30,
};
const LOW_VOLUME_OPTIONS = {
	...STANDARD_CUSTOMER_OPTIONS,
	cpu: 'gcf_gen1' as const,
	concurrency: 1,
	maxInstances: 3,
};

// Both queues process one item at a time. Retry windows and runtime identities differ.
const SERIAL_TASK_OPTIONS = {
	labels: MANAGED_RESOURCE_LABELS,
	cpu: 1 as const,
	maxInstances: 1,
	minInstances: 0,
	concurrency: 1,
	rateLimits: { maxConcurrentDispatches: 1, maxDispatchesPerSecond: 1 },
};

setGlobalOptions({
	region: FUNCTION_REGION,
	...(process.env['SANTASHOP_EMAIL_TRANSPORT'] === 'sink'
		? {
				vpcConnector:
					'projects/santas-workshop-test/locations/us-central1/connectors/load-email',
				vpcConnectorEgressSettings: 'ALL_TRAFFIC' as const,
			}
		: {
				vpcConnector: RESET_VALUE,
				vpcConnectorEgressSettings: RESET_VALUE,
			}),
	...(FUNCTIONS_SERVICE_ACCOUNT
		? { serviceAccount: FUNCTIONS_SERVICE_ACCOUNT }
		: {}),
});

export const emailIsolationProbe =
	process.env['SANTASHOP_EMAIL_TRANSPORT'] === 'sink'
		? onRequest(
				{
					invoker: 'private',
					maxInstances: 1,
					minInstances: 0,
					concurrency: 1,
					timeoutSeconds: 30,
				},
				async (_request, response) => {
					try {
						response.json(
							await (
								await import('../../scripts/load/functions/emailIsolationProbe')
							).probeEmailIsolation(),
						);
					} catch {
						response.status(503).json({
							isolated: false,
							reason: 'Email isolation probe failed.',
						});
					}
				},
			)
		: undefined;

export const publicParametersGateway = onRequest(
	{
		...REMOTE_CONFIG_READER_IDENTITY,
		memory: '256MiB',
		cpu: 1,
		concurrency: 80,
		maxInstances: 2,
		minInstances: 0,
		timeoutSeconds: 15,
		// Signup keeps its Auth-capable runtime; configuration readers gain no Auth permissions.
		invoker: RUNNING_IN_FUNCTIONS_EMULATOR
			? 'private'
			: [
					REMOTE_CONFIG_READER_IDENTITY.serviceAccount!,
					...(FUNCTIONS_SERVICE_ACCOUNT
						? [FUNCTIONS_SERVICE_ACCOUNT]
						: []),
				],
	},
	publicParametersGatewayHandler,
);

// Keep the original module boundaries. Handler code loads only after invocation
// so unrelated triggers do not initialize Firestore clients or mail transports.
type Handler<Data, Result> = (request: CallableRequest<Data>) => Promise<Result>;

function namedCallable<Module, Data, Result>(
	name: string, load: () => Promise<Module>, select: (module: Module) => Handler<Data, Result>,
	options: CallableOptions<Data> = LOW_VOLUME_OPTIONS,
): CallableFunction<Data, Promise<Result>> {
	return onCall(options, observeCallableHandler<Data, Result>(name, async (request) => {
		const handler = select(await load());
		return handler(request);
	}));
}

function callable<Data, Result>(
	name: string, load: () => Promise<{ default: Handler<Data, Result> }>, options?: CallableOptions<Data>,
): CallableFunction<Data, Promise<Result>> {
	return namedCallable(name, load, (module) => module.default, options);
}

const DRAFT_OPTIONS = { ...SIGNUP_DRAFT_OPTIONS, ...REMOTE_CONFIG_READER_IDENTITY };
const CUSTOMER_READER_OPTIONS = { ...STANDARD_CUSTOMER_OPTIONS, ...REMOTE_CONFIG_READER_IDENTITY };
const READER_OPTIONS = { ...LOW_VOLUME_OPTIONS, ...REMOTE_CONFIG_READER_IDENTITY };
const PUBLISHER_OPTIONS = { ...LOW_VOLUME_OPTIONS, ...REMOTE_CONFIG_PUBLISHER_IDENTITY };

export const changeAccountInformation = callable(
	'changeAccountInformation', () => import('./fn/changeAccountInformation'), STANDARD_CUSTOMER_OPTIONS,
);

/**
 * Runs a method to validate and complete a user registration record.
 * This process locks down their selected dateTimeSlot, sends an email
 * and sets the submitted timestamp on their record.
 *
 * @remarks
 * registration-email, RegistrationSearchIndex
 */
export const completeRegistration = callable(
	'completeRegistration', () => import('./fn/completeRegistration'), SIGNUP_COMPLETION_OPTIONS,
);
export const saveDraftChild = callable('saveDraftChild', () => import('./fn/saveDraftChild'), DRAFT_OPTIONS);
export const deleteDraftChild = callable('deleteDraftChild', () => import('./fn/deleteDraftChild'), DRAFT_OPTIONS);
export const setDraftAppointment = callable(
	'setDraftAppointment', () => import('./fn/setDraftAppointment'), DRAFT_OPTIONS,
);
export const newAccount = callable('newAccount', () => import('./fn/newAccount'), NEW_ACCOUNT_OPTIONS);

const loadShopperAccess = () => import('./fn/shopperAccess');
export const getShopperAccessStatus = namedCallable(
	'getShopperAccessStatus', loadShopperAccess, (api) => api.getShopperAccessStatus, STANDARD_CUSTOMER_OPTIONS,
);
export const callableSetShopperAccess = namedCallable(
	'callableSetShopperAccess', loadShopperAccess, (api) => api.setShopperAccess,
);
export const callableGetShopperAccess = namedCallable(
	'callableGetShopperAccess', loadShopperAccess, (api) => api.getAdminShopperAccess,
);
export const checkInTiming = callable('checkInTiming', () => import('./fn/callableCheckInTiming'));

const loadRegistrationReview = () => import('./fn/registrationReview');
export const listRegistrationReviewCases = namedCallable(
	'listRegistrationReviewCases', loadRegistrationReview, (api) => api.listRegistrationReviewCases,
);
export const getRegistrationReviewCase = namedCallable(
	'getRegistrationReviewCase', loadRegistrationReview, (api) => api.getRegistrationReviewCase,
);
export const setRegistrationReviewStatus = namedCallable(
	'setRegistrationReviewStatus', loadRegistrationReview, (api) => api.setRegistrationReviewStatus,
);
export const addRegistrationReviewNote = namedCallable(
	'addRegistrationReviewNote', loadRegistrationReview, (api) => api.addRegistrationReviewNote,
);
export const performRegistrationReviewAction = callable(
	'performRegistrationReviewAction', () => import('./fn/performRegistrationReviewAction'),
);

export const undoRegistration = callable(
	'undoRegistration', () => import('./fn/undoRegistration'), CUSTOMER_READER_OPTIONS,
);
export const changeRegistrationDateTime = callable(
	'changeRegistrationDateTime', () => import('./fn/changeRegistrationDateTime'), CUSTOMER_READER_OPTIONS,
);
export const updateEmailAddress = callable(
	'updateEmailAddress', () => import('./fn/updateEmailAddress'), STANDARD_CUSTOMER_OPTIONS,
);

export const checkIn = callable('checkIn', () => import('./fn/checkIn'), EVENT_HOT_PATH_OPTIONS);
export const resolveRegistrationScan = callable(
	'resolveRegistrationScan', () => import('./fn/resolveRegistrationScan'), EVENT_HOT_PATH_OPTIONS,
);
export const checkInWithEdit = callable(
	'checkInWithEdit', () => import('./fn/checkInWithEdit'), EVENT_STANDARD_OPTIONS,
);
export const onSiteRegistration = callable(
	'onSiteRegistration', () => import('./fn/onSiteRegistration'), EVENT_STANDARD_OPTIONS,
);
export const callableAdminPreRegister = callable(
	'callableAdminPreRegister', () => import('./fn/callableAdminPreRegister'), EVENT_STANDARD_OPTIONS,
);

export const callableResendRegistrationEmail = callable(
	'callableResendRegistrationEmail', () => import('./fn/callableResendRegistrationEmail'),
	{ ...LOW_VOLUME_OPTIONS, maxInstances: 2 },
);
export const callableListEmailTemplates = callable(
	'callableListEmailTemplates', () => import('./fn/callableListEmailTemplates'),
);
export const callableGetEmailTemplate = callable(
	'callableGetEmailTemplate', () => import('./fn/callableGetEmailTemplate'),
);
export const callableGetEmailTemplateRevision = callable(
	'callableGetEmailTemplateRevision', () => import('./fn/callableGetEmailTemplateRevision'),
);
export const callableSaveEmailTemplateRevision = callable(
	'callableSaveEmailTemplateRevision', () => import('./fn/callableSaveEmailTemplateRevision'),
);
export const callableDeleteEmailTemplate = callable(
	'callableDeleteEmailTemplate', () => import('./fn/callableDeleteEmailTemplate'),
);
export const callablePublishEmailTemplate = callable(
	'callablePublishEmailTemplate', () => import('./fn/callablePublishEmailTemplate'),
);
export const callableSendTestEmailTemplate = callable(
	'callableSendTestEmailTemplate', () => import('./fn/callableSendTestEmailTemplate'),
);

const loadStaff = () => import('./fn/staffAccounts');
export const callableCreateStaffUser = namedCallable(
	'callableCreateStaffUser', loadStaff, (api) => api.callableCreateStaffUser,
);
export const callableUpdateStaffUser = namedCallable(
	'callableUpdateStaffUser', loadStaff, (api) => api.callableUpdateStaffUser,
);
export const callableDeleteStaffUser = namedCallable(
	'callableDeleteStaffUser', loadStaff, (api) => api.callableDeleteStaffUser,
);

const loadOwnerOperations = () => import('./fn/ownerOperations');
export const callablePreviewOwnerOperation = namedCallable(
	'callablePreviewOwnerOperation', loadOwnerOperations, (api) => api.previewOwnerOperation,
	{ ...LOW_VOLUME_OPTIONS, memory: '512MiB', timeoutSeconds: 120 },
);
export const callableStartOwnerOperation = namedCallable(
	'callableStartOwnerOperation', loadOwnerOperations, (api) => api.startOwnerOperation,
);
export const callableGetOwnerOperation = namedCallable(
	'callableGetOwnerOperation', loadOwnerOperations, (api) => api.getOwnerOperation,
);
export const callableGetOwnerExportUrl = namedCallable(
	'callableGetOwnerExportUrl', loadOwnerOperations, (api) => api.getOwnerExportUrl,
);

export const ownerOperationWorker = onTaskDispatched(
	{
		...SERIAL_TASK_OPTIONS,
		memory: '512MiB',
		timeoutSeconds: 1800,
		retryConfig: {
			maxAttempts: 3,
			minBackoffSeconds: 30,
			maxBackoffSeconds: 300,
			maxDoublings: 3,
			maxRetrySeconds: 3600,
		},
	},
	async (request) => {
		await (await import('./fn/ownerOperationWorker')).default(request);
	},
);

// ------------------------------------- WAITING LIST

const loadWaitingList = () => import('./fn/waitingList');
export const getWaitingListState = namedCallable(
	'getWaitingListState', loadWaitingList, (api) => api.getWaitingListState, CUSTOMER_READER_OPTIONS,
);
export const setWaitingListMembership = namedCallable(
	'setWaitingListMembership', loadWaitingList, (api) => api.setWaitingListMembership, CUSTOMER_READER_OPTIONS,
);

const loadWaitingListSettings = () => import('./fn/waitingListSettings');
export const readWaitingListSettings = namedCallable(
	'readWaitingListSettings', loadWaitingListSettings, (api) => api.readWaitingListSettings, READER_OPTIONS,
);
export const publishWaitingListSettings = namedCallable(
	'publishWaitingListSettings', loadWaitingListSettings, (api) => api.publishWaitingListSettings,
	PUBLISHER_OPTIONS,
);

const loadWaitingListCampaigns = () => import('./fn/waitingListCampaigns');
export const previewWaitingListCampaign = namedCallable(
	'previewWaitingListCampaign', loadWaitingListCampaigns, (api) => api.previewWaitingListCampaign,
	READER_OPTIONS,
);
export const startWaitingListCampaign = namedCallable(
	'startWaitingListCampaign', loadWaitingListCampaigns, (api) => api.startWaitingListCampaign, READER_OPTIONS,
);
export const getWaitingListCampaign = namedCallable(
	'getWaitingListCampaign', loadWaitingListCampaigns, (api) => api.getWaitingListCampaign,
);
export const listWaitingListCampaigns = namedCallable(
	'listWaitingListCampaigns', loadWaitingListCampaigns, (api) => api.listWaitingListCampaigns,
);
export const resumeWaitingListCampaign = namedCallable(
	'resumeWaitingListCampaign', loadWaitingListCampaigns, (api) => api.resumeWaitingListCampaign, READER_OPTIONS,
);

export const waitingListEmailWorker = onTaskDispatched(
	{
		...SERIAL_TASK_OPTIONS,
		...REMOTE_CONFIG_READER_IDENTITY,
		// Match the Admin SDK task OIDC identity without making the worker public.
		invoker:
			process.env['SANTASHOP_FUNCTIONS_SERVICE_ACCOUNT'] ??
			REMOTE_CONFIG_READER_IDENTITY.serviceAccount ??
			'private',
		memory: '256MiB',
		timeoutSeconds: 540,
		retryConfig: {
			maxAttempts: 5,
			minBackoffSeconds: 60,
			maxBackoffSeconds: 600,
		},
	},
	async (request) =>
		(await import('./fn/waitingListEmailWorker')).default(request),
);

// ------------------------------------- TRIGGER FUNCTIONS

const EMAIL_TRIGGER_OPTIONS = {
	labels: MANAGED_RESOURCE_LABELS, memory: '256MiB' as const,
	maxInstances: 2, minInstances: 0, timeoutSeconds: 120,
};
const EMAIL_TRIGGERS_ENABLED = !RUNNING_IN_FUNCTIONS_EMULATOR || SEND_EMAILS_FROM_FUNCTIONS_EMULATOR;

export const sendNewRegistrationEmails = onDocumentCreated(
	{
		...EMAIL_TRIGGER_OPTIONS,
		document: 'tmp_registrationemails/{docId}',
		retry: true, cpu: 1, concurrency: 5,
	},
	observeDocumentHandler('sendNewRegistrationEmails', async (event) => {
		if (!event.data || !EMAIL_TRIGGERS_ENABLED) return;
		const send = (await import('./fn/sendRegistrationEmail')).default;
		await send(event.data, { eventId: event.id, eventTime: event.time });
	}),
);

export const sendRegistrationReviewEmail = onDocumentCreated(
	{
		...EMAIL_TRIGGER_OPTIONS,
		document: 'registrationReviewSeasons/{season}/cases/{caseId}/actions/{actionId}/email/{jobId}',
		retry: false,
	},
	observeDocumentHandler('sendRegistrationReviewEmail', async (event) => {
		if (!event.data || !EMAIL_TRIGGERS_ENABLED) return;
		const send = (await import('./fn/sendRegistrationReviewEmail')).default;
		await send(event.data, event.time);
	}),
);

export const captureRegistrationReviewChange = onDocumentWritten(
	{
		document: 'registrations/{registrationId}',
		retry: true,
		maxInstances: 3,
		memory: '256MiB',
		timeoutSeconds: 30,
		labels: MANAGED_RESOURCE_LABELS,
	},
	observeDocumentHandler('captureRegistrationReviewChange', async (event) =>
		(
			await import('./fn/scheduledRegistrationReview')
		).captureRegistrationReviewChange(event),
	),
);

export const scheduledRegistrationReview = onSchedule(
	{
		schedule: '0 2 * * *',
		timeZone: SHOP_TIME_ZONE,
		maxInstances: 1,
		concurrency: 1,
		timeoutSeconds: 360,
		retryCount: 0,
		memory: '256MiB',
		labels: MANAGED_RESOURCE_LABELS,
	},
	observeScheduledHandler('scheduledRegistrationReview', async () =>
		(
			await import('./fn/scheduledRegistrationReview')
		).runScheduledRegistrationReview(),
	),
);

// Node 24 and the Firestore client exceeded 128 MiB during cold starts.
// Keep a single worker for each configured seasonal job.
function scheduled(
	name: string, schedule: string, timeoutSeconds: number, load: () => Promise<{ default: () => Promise<unknown> }>,
): ScheduleFunction {
	return onSchedule({
		labels: MANAGED_RESOURCE_LABELS,
		schedule, timeZone: SHOP_TIME_ZONE, timeoutSeconds,
		memory: '256MiB', cpu: 'gcf_gen1', concurrency: 1, maxInstances: 1,
	}, observeScheduledHandler(name, async () => {
		await (await load()).default();
	}));
}

export const scheduledFirestoreBackup = scheduled(
	'scheduledFirestoreBackup', SCHEDULED_FIRESTORE_BACKUP, 240, () => import('./fn/scheduledFirestoreBackup'),
);

// The configured schedule controls test and seasonal reconciliation cadence.
export const scheduledDateTimeSlotCounters = scheduled(
	'scheduledDateTimeSlotCounters', SCHEDULED_DATETIME_SLOT_COUNTERS, 30,
	() => import('./fn/reconcileAppointmentCounters'),
);

export const scheduledRegistrationStats = scheduled(
	'scheduledRegistrationStats', SCHEDULED_REGISTRATION_STATS, 240, () => import('./fn/scheduledRegistrationStats'),
);

export const scheduledUserStats = scheduled(
	'scheduledUserStats', SCHEDULED_USER_STATS, 60, () => import('./fn/scheduledUserStats'),
);

export const scheduledCheckInStats = scheduled(
	'scheduledCheckInStats', SCHEDULED_CHECKIN_STATS, 60, () => import('./fn/scheduledCheckInStats'),
);
export const updatePreferredLanguage = callable(
	'updatePreferredLanguage', () => import('./fn/updatePreferredLanguage'), STANDARD_CUSTOMER_OPTIONS,
);
export const requestPasswordReset = callable(
	'requestPasswordReset', () => import('./fn/requestPasswordReset'), STANDARD_CUSTOMER_OPTIONS,
);


const loadPublicParametersSettings = () => import('./fn/publicParametersSettings');
export const readPublicParametersSettings = namedCallable(
	'readPublicParametersSettings', loadPublicParametersSettings, (api) => api.readPublicParametersSettings,
	READER_OPTIONS,
);
export const publishPublicParametersSettings = namedCallable(
	'publishPublicParametersSettings', loadPublicParametersSettings, (api) => api.publishPublicParametersSettings,
	PUBLISHER_OPTIONS,
);

// ------------------------------------- TEST HELPER FUNCTIONS (Emulator Only)
// These functions are only available when running in the Firebase emulator
// They should NOT be deployed to production

const assertEmulatorOnly = (): void => {
	const isRunningInEmulator =
		process.env['FUNCTIONS_EMULATOR'] === 'true' ||
		!!process.env['FIREBASE_EMULATOR_HUB'];

	if (!isRunningInEmulator) {
		throw new HttpsError(
			'failed-precondition',
			'Test helper functions are only available in the Firebase emulator.',
		);
	}
};

const emulatorOnly = <TFunction>(
	createFunction: () => TFunction,
): TFunction | undefined =>
	RUNNING_IN_FUNCTIONS_EMULATOR ? createFunction() : undefined;

export const testInspectRegistrationBoundary = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler(
			'testInspectRegistrationBoundary',
			async (request: CallableRequest<{ emailAddress: string }>) => {
				assertEmulatorOnly();
				const { inspectRegistrationBoundary } =
					await import('./fn/testBoundaryHelpers');
				return inspectRegistrationBoundary(request.data?.emailAddress);
			},
		),
	),
);

export const testUpdateDateTimeSlot = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testUpdateDateTimeSlot', async (request: CallableRequest<{
			id: string; changes?: import('./fn/testBoundaryHelpers').TestDateTimeSlotUpdate;
		}>) => {
			assertEmulatorOnly();
			const { updateDateTimeSlot } =
				await import('./fn/testBoundaryHelpers');
			await updateDateTimeSlot(
				request.data?.id,
				request.data?.changes ?? {},
			);
			return { success: true };
		}),
	),
);

export const testSetBookingClock = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSetBookingClock', async (request: CallableRequest<{ now: string | null }>) => {
			assertEmulatorOnly();
			return (await import('./fn/testBookingClock')).testSetBookingClock(
				request,
			);
		}),
	),
);

/**
 * Seeds the database with test parameters.
 * Emulator only.
 */
export const testSeedScenario = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedScenario', async (request) => {
			assertEmulatorOnly();

			const { seedTestScenario } = await import('./fn/testHelpers');
			const scenario =
				typeof request.data === 'object' &&
				request.data !== null &&
				'scenario' in request.data
					? ((request.data as { scenario?: string }).scenario ??
						'default')
					: 'default';

			await seedTestScenario(scenario);
			return { success: true };
		}),
	),
);

/**
 * Seeds public parameters with custom values.
 * Emulator only.
 */
export const testSeedPublicParameters = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedPublicParameters', async (request) => {
			assertEmulatorOnly();

			const { seedPublicParameters } = await import('./fn/testHelpers');
			await seedPublicParameters(
				typeof request.data === 'object' && request.data !== null
					? request.data
					: {},
			);

			return { success: true };
		}),
	),
);

/**
 * Clears all test data from Firestore and Auth.
 * Emulator only.
 */
export const testClearAllData = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testClearAllData', async () => {
			assertEmulatorOnly();

			const { clearAllData } = await import('./fn/testHelpers');
			await clearAllData();
			return { success: true };
		}),
	),
);

/**
 * Seeds an admin auth user with custom admin claims.
 * Emulator only.
 */
export const testSeedAdminUser = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedAdminUser', async (request) => {
			assertEmulatorOnly();

			const { seedAdminUser } = await import('./fn/testHelpers');
			const data =
				typeof request.data === 'object' && request.data !== null
					? request.data
					: {};

			const emailAddress =
				'emailAddress' in data && typeof data.emailAddress === 'string'
					? data.emailAddress
					: 'admin-e2e@test.com';
			const password =
				'password' in data && typeof data.password === 'string'
					? data.password
					: undefined;
			const uid =
				'uid' in data && typeof data.uid === 'string'
					? data.uid
					: undefined;
			const ownerClaim =
				'owner' in data && typeof data.owner === 'boolean'
					? data.owner
					: false;
			const roles = Array.isArray((data as { roles?: unknown }).roles)
				? ((data as { roles: unknown[] }).roles.filter(
						(
							role,
						): role is
							'admin' | 'checkin' | 'registration-review' =>
							role === 'admin' ||
							role === 'checkin' ||
							role === 'registration-review',
					) as ('admin' | 'checkin' | 'registration-review')[])
				: undefined;

			if (!password) {
				throw new HttpsError(
					'invalid-argument',
					'testSeedAdminUser requires a password.',
				);
			}

			return seedAdminUser({
				emailAddress,
				password,
				uid,
				incompleteSignup: 'incompleteSignup' in data && data.incompleteSignup === true,
				owner: ownerClaim,
				roles,
			});
		}),
	),
);

/**
 * Seeds date/time slots for e2e schedule-editor tests.
 * Emulator only.
 */
export const testSeedDateTimeSlots = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedDateTimeSlots', async (request) => {
			assertEmulatorOnly();

			const { seedDateTimeSlots } = await import('./fn/testHelpers');
			const data =
				typeof request.data === 'object' && request.data !== null
					? request.data
					: {};
			const slots = Array.isArray((data as { slots?: unknown[] }).slots)
				? ((data as { slots: unknown[] }).slots as {
						id?: string;
						programYear: number;
						dateTime: string;
						maxSlots: number;
						slotsReserved?: number;
						enabled?: boolean;
						lastUpdated?: string;
					}[])
				: [];

			return seedDateTimeSlots(slots);
		}),
	),
);

/**
 * Seeds submitted-registration lookup index documents for e2e search tests.
 * Emulator only.
 */
export const testSeedRegistrationSearchIndex = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler(
			'testSeedRegistrationSearchIndex',
			async (request) => {
				assertEmulatorOnly();

				const { seedRegistrationSearchIndex } =
					await import('./fn/testHelpers');
				const data =
					typeof request.data === 'object' && request.data !== null
						? request.data
						: {};
				const records = Array.isArray(
					(data as { records?: unknown[] }).records,
				)
					? ((data as { records: unknown[] }).records as {
							id?: string;
							firstName: string;
							lastName: string;
							emailAddress: string;
							customerId: string;
							zip: string;
							code?: string;
						}[])
					: [];

				return seedRegistrationSearchIndex(records);
			},
		),
	),
);

/** Seeds a complete registration for E2E operational flows. Emulator only. */
export const testSeedRegistration = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedRegistration', async (request) => {
			assertEmulatorOnly();
			if (typeof request.data !== 'object' || request.data === null) {
				throw new HttpsError(
					'invalid-argument',
					'Registration seed is required.',
				);
			}
			const { seedRegistration } = await import('./fn/testHelpers');
			await seedRegistration(
				request.data as Parameters<typeof seedRegistration>[0],
			);
			return { success: true };
		}),
	),
);

/** Reads registration QR lifecycle evidence for browser E2E assertions. Emulator only. */
export const testInspectRegistrationQrLifecycle = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler(
			'testInspectRegistrationQrLifecycle',
			async (request) => {
				assertEmulatorOnly();
				const data =
					typeof request.data === 'object' && request.data !== null
						? (request.data as { emailAddress?: unknown })
						: {};
				if (
					typeof data.emailAddress !== 'string' ||
					!data.emailAddress.trim()
				) {
					throw new HttpsError(
						'invalid-argument',
						'Email address is required.',
					);
				}
				const { inspectRegistrationQrLifecycle } =
					await import('./fn/testHelpers');
				return inspectRegistrationQrLifecycle(data.emailAddress);
			},
		),
	),
);

/** Reads display-safe scan audit attempts and risk summaries. Emulator only. */
export const testInspectRegistrationScanAudit = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler(
			'testInspectRegistrationScanAudit',
			async (request) => {
				assertEmulatorOnly();
				const data =
					typeof request.data === 'object' && request.data !== null
						? (request.data as { emailAddress?: unknown })
						: {};
				if (
					typeof data.emailAddress !== 'string' ||
					!data.emailAddress.trim()
				) {
					throw new HttpsError(
						'invalid-argument',
						'Email address is required.',
					);
				}
				const { inspectRegistrationScanAudit } =
					await import('./fn/testHelpers');
				return inspectRegistrationScanAudit(data.emailAddress);
			},
		),
	),
);

/** Reads queued registration-email path snapshots. Emulator only. */
export const testInspectQueuedRegistrationEmails = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler(
			'testInspectQueuedRegistrationEmails',
			async (request) => {
				assertEmulatorOnly();
				const data =
					typeof request.data === 'object' && request.data !== null
						? (request.data as { emailAddress?: unknown })
						: {};
				if (
					typeof data.emailAddress !== 'string' ||
					!data.emailAddress.trim()
				) {
					throw new HttpsError(
						'invalid-argument',
						'Email address is required.',
					);
				}
				const { inspectQueuedRegistrationEmails } =
					await import('./fn/testHelpers');
				return inspectQueuedRegistrationEmails(data.emailAddress);
			},
		),
	),
);

/** Seeds current/prior-season paginated scan-risk fixtures. Emulator only. */
export const testSeedScanRiskHistory = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedScanRiskHistory', async (request) => {
			assertEmulatorOnly();
			if (typeof request.data !== 'object' || request.data === null) {
				throw new HttpsError(
					'invalid-argument',
					'Scan-risk seed is required.',
				);
			}
			const { seedScanRiskHistory } = await import('./fn/testHelpers');
			await seedScanRiskHistory(
				request.data as Parameters<typeof seedScanRiskHistory>[0],
			);
			return { success: true };
		}),
	),
);

/**
 * Seeds a schedule statistics document for reporting E2E tests.
 * Emulator only.
 */
export const testSeedScheduleStats = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedScheduleStats', async (request) => {
			assertEmulatorOnly();

			const { seedScheduleStats } = await import('./fn/testHelpers');
			const data =
				typeof request.data === 'object' && request.data !== null
					? (request.data as {
							programYear?: unknown;
							dateTimeCounts?: unknown;
						})
					: {};
			if (
				typeof data.programYear !== 'number' || !Number.isInteger(data.programYear) ||
				!Array.isArray(data.dateTimeCounts)
			) {
				throw new HttpsError(
					'invalid-argument',
					'programYear and dateTimeCounts are required.',
				);
			}

			await seedScheduleStats({
				programYear: data.programYear,
				dateTimeCounts: data.dateTimeCounts as {
					dateTime: string;
					count: number;
				}[],
			});
			return { success: true };
		}),
	),
);

/** Seeds registration, check-in, and user statistics documents for reporting E2E tests. */
export const testSeedReportingStats = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedReportingStats', async (request) => {
			assertEmulatorOnly();
			if (typeof request.data !== 'object' || request.data === null) {
				throw new HttpsError(
					'invalid-argument',
					'Reporting seed is required.',
				);
			}

			const data = request.data as {
				registration?: unknown;
				checkIn?: unknown;
				user?: unknown;
			};
			const { seedRegistrationStats, seedCheckInStats, seedUserStats } =
				await import('./fn/testHelpers');

			if (data.registration) {
				await seedRegistrationStats(
					data.registration as Parameters<
						typeof seedRegistrationStats
					>[0],
				);
			}
			if (data.checkIn) {
				await seedCheckInStats(
					data.checkIn as Parameters<typeof seedCheckInStats>[0],
				);
			}
			if (data.user) {
				await seedUserStats(
					data.user as Parameters<typeof seedUserStats>[0],
				);
			}

			return { success: true };
		}),
	),
);

/**
 * Marks an emulator customer as checked in for customer E2E tests.
 * Emulator only.
 */
export const testSeedCheckIn = emulatorOnly(() =>
	onCall(
		{ enforceAppCheck: false },
		observeCallableHandler('testSeedCheckIn', async (request) => {
			assertEmulatorOnly();

			const data =
				typeof request.data === 'object' && request.data !== null
					? (request.data as { emailAddress?: unknown })
					: {};
			if (typeof data.emailAddress !== 'string' || !data.emailAddress) {
				throw new HttpsError(
					'invalid-argument',
					'emailAddress is required to seed a check-in',
				);
			}

			const { seedCheckInForEmail } = await import('./fn/testHelpers');
			return seedCheckInForEmail(data.emailAddress);
		}),
	),
);

export const testReadPublicParameters = emulatorOnly(() =>
	onCall(
		{ ...LOW_VOLUME_OPTIONS, enforceAppCheck: false },
		observeCallableHandler('testReadPublicParameters', async () => {
			const { getPublicParameters, isLocalPublicParameters } =
				await import('./utility/public-parameters');
			if (!isLocalPublicParameters())
				throw new HttpsError(
					'failed-precondition',
					'Verified emulators are required.',
				);
			return getPublicParameters();
		}),
	),
);

export const testReadWaitingListSettings = emulatorOnly(() =>
	onCall({ ...LOW_VOLUME_OPTIONS, enforceAppCheck: false }, async () => {
		assertEmulatorOnly();
		return (
			await import('./utility/waiting-list-settings')
		).getWaitingListSettings();
	}),
);

export const testSeedWaitingListSettings = emulatorOnly(() =>
	onCall(
		{ ...LOW_VOLUME_OPTIONS, enforceAppCheck: false },
		async (request) => {
			assertEmulatorOnly();
			const { parseWaitingListSettings } = await import('./models');
			const { default: admin } = await import('./firebase-admin');
			await admin
				.firestore()
				.doc('_testConfig/waitingList')
				.set(parseWaitingListSettings(request.data));
			return true;
		},
	),
);
