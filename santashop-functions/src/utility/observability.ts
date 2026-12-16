import * as logger from 'firebase-functions/logger';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { isAdminToken } from './capabilities';
import { getErrorCode, getErrorMessage, getErrorStatus, serializeError } from './errors';

export type StructuredLogMetadata = Record<string, unknown>;
type Log = (message: string, metadata?: StructuredLogMetadata) => void;

export interface FunctionLogger {
	debug: Log;
	info: Log;
	warn: Log;
	error: (message: string, metadata?: StructuredLogMetadata, error?: unknown) => void;
}

function record(value: unknown): StructuredLogMetadata | undefined {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as StructuredLogMetadata : undefined;
}

function keys(value: unknown): string[] | undefined {
	const fields = record(value);
	return fields && Object.keys(fields).sort((left, right) => left.localeCompare(right));
}

function text(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function errorMetadata(error: unknown): StructuredLogMetadata {
	return {
		errorCode: getErrorCode(error),
		errorMessage: getErrorMessage(error),
		errorStatus: getErrorStatus(error),
		errorDetails: serializeError(error),
	};
}

export function createFunctionLogger(functionName: string): FunctionLogger {
	const write = (level: keyof FunctionLogger): FunctionLogger['error'] => (message, metadata, error) => {
		const fields = { functionName, ...metadata, ...(error === undefined ? {} : errorMetadata(error)) };
		logger[level](message, Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)));
	};
	return { debug: write('debug'), info: write('info'), warn: write('warn'), error: write('error') };
}

type TriggerType = 'callable' | 'firestore' | 'pubsub' | 'scheduled';
type AsyncHandler<T, R> = (argument: T) => Promise<R>;

function observe<T, R>(
	functionName: string,
	triggerType: TriggerType,
	handler: AsyncHandler<T, R>,
	describe: (argument: T) => StructuredLogMetadata,
): AsyncHandler<T, R> {
	const log = createFunctionLogger(functionName);
	return async (argument) => {
		const metadata = { triggerType, ...describe(argument) };
		const start = Date.now();
		const outcome = (): StructuredLogMetadata => ({ ...metadata, durationMs: Date.now() - start });
		log.info('Function invocation started', metadata);
		try {
			const result = await handler(argument);
			log.info('Function invocation succeeded', outcome());
			return result;
		} catch (error) {
			log.error('Function invocation failed', outcome(), error);
			throw error;
		}
	};
}

export function observeCallableHandler<TData, TResult>(
	functionName: string, handler: AsyncHandler<CallableRequest<TData>, TResult>,
): AsyncHandler<CallableRequest<TData>, TResult> {
	return observe(functionName, 'callable', handler, ({ auth, data }) => ({
		authUid: auth?.uid ?? null,
		isAuthenticated: Boolean(auth?.uid),
		isAdmin: isAdminToken(record(auth?.token) ?? {}),
		dataType: Array.isArray(data) ? 'array' : data === null ? 'null' : typeof data,
		dataKeys: keys(data),
	}));
}

type EventObserver = <T, R>(functionName: string, handler: AsyncHandler<T, R>) => AsyncHandler<T, R>;

function eventObserver(
	type: Exclude<TriggerType, 'callable'>,
	describe: (event: StructuredLogMetadata) => StructuredLogMetadata,
): EventObserver {
	return (functionName, handler) => observe(functionName, type, handler, (event) => {
		const envelope = record(event) ?? {};
		return { eventId: text(envelope['id']), ...describe(envelope) };
	});
}

export const observeDocumentHandler = eventObserver('firestore', (event) => {
	const data = record(event['data']);
	return {
		paramKeys: keys(event['params']),
		documentId: text(data?.['id']),
		documentPath: text(record(data?.['ref'])?.['path']),
	};
});

export const observeScheduledHandler = eventObserver('scheduled', (event) => ({
	scheduleTime: text(event['scheduleTime']) ?? text(event['time']) ?? text(event['timestamp']),
}));

export const observePubsubHandler = eventObserver('pubsub', (event) => {
	const message = record(record(event['data'])?.['message']);
	return {
		messageId: text(message?.['messageId']),
		publishTime: text(message?.['publishTime']),
		attributeKeys: keys(message?.['attributes']),
	};
});
