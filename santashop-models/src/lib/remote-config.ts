import type { PublicParameters } from './parameters';

// This module is also loaded directly by Node's release tooling. Keep it free of runtime imports.
export const PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY = 'santashop_public_parameters';
export const EMAIL_SENDING_PARAMETER = 'santashop_email_sending_enabled';

export const PUBLIC_PARAMETERS_GATEWAY_URL_ENV = 'SANTASHOP_REMOTE_CONFIG_GATEWAY_URL';

/** The client and release check must agree on the exact origin used as the token audience. */
export function assertSettingsGateway(url: URL): void {
	if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash)
		throw new Error(`${PUBLIC_PARAMETERS_GATEWAY_URL_ENV} must be a private HTTPS gateway URL.`);
	if (url.pathname !== '/' || !/^publicparametersgateway-[a-z0-9-]+\.a\.run\.app$/u.test(url.hostname))
		throw new Error(`${PUBLIC_PARAMETERS_GATEWAY_URL_ENV} does not identify the public settings gateway.`);
}

type Schema<T> = {
	[K in keyof T]: T[K] extends boolean ? 'boolean' : T[K] extends string ? 'string' : Schema<T[K]>;
};

const publicSettings: Schema<PublicParameters> = {
	registrationEnabled: 'boolean',
	maintenanceModeEnabled: 'boolean',
	weatherModeEnabled: 'boolean',
	createAccountEnabled: 'boolean',
	messageEn: 'string',
	messageEs: 'string',
	admin: {
		checkinEnabled: 'boolean',
		onsiteRegistrationEnabled: 'boolean',
		preRegistrationEnabled: 'boolean',
		allowCancelRegistration: 'boolean',
		allowChangeRegistration: 'boolean',
	},
	globalAlert: {
		displayAlert: 'boolean',
		titleEn: 'string',
		titleEs: 'string',
		messageEn: 'string',
		messageEs: 'string',
	},
};

interface Fields {
	[name: string]: 'boolean' | 'string' | Fields;
}

/** Copy only the declared fields, without coercing or retaining nested objects. */
function parseFields(input: unknown, fields: Fields, name = ''): object {
	if (!input || typeof input !== 'object' || Array.isArray(input))
		throw new Error(`${name || 'Settings'} must be an object.`);
	if (Object.keys(input).some((key) => !Object.hasOwn(fields, key)))
		throw new Error(`${name || 'Settings'} contains an unknown field.`);

	const result: Record<string, unknown> = {};
	for (const [key, type] of Object.entries(fields)) {
		const value = (input as Record<string, unknown>)[key];
		const path = name ? `${name}.${key}` : key;
		if (typeof type === 'object') result[key] = parseFields(value, type, path);
		else if (typeof value === type) result[key] = value;
		else throw new Error(`${path} must be a ${type}.`);
	}
	return result;
}

export const parsePublicParameters = (input: unknown): PublicParameters =>
	parseFields(input, publicSettings) as PublicParameters;

export const parsePublicParametersJson = (input: string): PublicParameters =>
	parsePublicParameters(JSON.parse(input) as unknown);

interface Parameter {
	valueType?: string;
	conditionalValues?: object;
	defaultValue?: object;
}

interface Template<T> {
	parameters?: Record<string, T>;
	parameterGroups?: Record<string, { parameters?: Record<string, T> }>;
}

/** Return the owning maps so edits also preserve any existing parameter group. */
export function parameterLocations<T>(template: Template<T>, key: string): Record<string, T>[] {
	return [
		template.parameters ?? {},
		...Object.values(template.parameterGroups ?? {}).map((group) => group.parameters ?? {}),
	].filter((parameters) => Object.hasOwn(parameters, key));
}

export function jsonParameter<T extends Parameter>(
	template: Template<T>, key: string, missing = 'The settings parameter must exist exactly once.',
): T {
	const locations = parameterLocations(template, key);
	if (locations.length !== 1) throw new Error(missing);
	const parameter = locations[0][key];
	if (parameter.valueType !== 'JSON') throw new Error('Settings must use the JSON value type.');
	if (Object.keys(parameter.conditionalValues ?? {}).length) throw new Error('Settings must be unconditional.');
	return parameter;
}

export function jsonDefault(parameter: Parameter): string {
	const value = parameter.defaultValue;
	if (!value || typeof value !== 'object' || !('value' in value) || typeof value.value !== 'string')
		throw new Error('Settings must have an explicit JSON default.');
	return value.value;
}

/** A missing, conditional, or malformed control must never authorize a send. */
export function readEmailSending(template: Template<Parameter>): boolean {
	const locations = parameterLocations(template, EMAIL_SENDING_PARAMETER);
	const parameter = locations[0]?.[EMAIL_SENDING_PARAMETER];
	const setting = parameter?.defaultValue;
	const value = setting && typeof setting === 'object' && 'value' in setting ? setting.value : undefined;
	if (locations.length !== 1 || parameter?.valueType !== 'BOOLEAN' ||
		Object.keys(parameter.conditionalValues ?? {}).length || (value !== 'true' && value !== 'false'))
		throw new Error('Email sending requires one unconditional BOOLEAN Remote Config value.');
	return value === 'true';
}
