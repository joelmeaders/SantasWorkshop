const fs = require('node:fs');
const path = require('node:path');

const ENV_LINE_PATTERN = /^([A-Za-z_]\w*)=(.*)$/u;

const unquote = (value) => {
	if (
		(value.startsWith('"') && value.endsWith('"')) ||
		(value.startsWith("'") && value.endsWith("'"))
	) {
		return value.slice(1, -1);
	}

	return value;
};

const loadEnvFile = (filePath, env = process.env) => {
	if (!fs.existsSync(filePath)) {
		return;
	}

	const fileContents = fs.readFileSync(filePath, 'utf8');
	for (const rawLine of fileContents.split(/\r?\n/u)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) {
			continue;
		}

		const match = ENV_LINE_PATTERN.exec(line);
		if (!match) {
			continue;
		}

		const [, key, rawValue] = match;
		if (env[key] !== undefined) {
			continue;
		}

		env[key] = unquote(rawValue.trim());
	}
};

const loadEnvFiles = (filePaths, env = process.env) => {
	for (const filePath of new Set(filePaths)) {
		loadEnvFile(filePath, env);
	}
};

const loadLocalEnvFiles = () => loadEnvFile(path.resolve(__dirname, '../.env'));

function configEnvironment(prefix) {
	const getEnvValue = (mode, key) => process.env[`${prefix(mode)}_${key}`];
	const requireEnvValue = (mode, key) => {
		const value = getEnvValue(mode, key);
		if (!value) throw new Error(`Missing required environment variable: ${prefix(mode)}_${key}`);
		return value;
	};
	return { getEnvValue, requireEnvValue };
}

function programYear(value) {
	const year = Number.parseInt(value, 10);
	if (!Number.isInteger(year) || year < 2000 || year > 2100) {
		throw new Error('SANTASHOP_PROGRAM_YEAR must be a four-digit year between 2000 and 2100.');
	}
	return year;
}

module.exports = {
	ENV_LINE_PATTERN, unquote, loadEnvFile, loadEnvFiles,
	loadLocalEnvFiles, configEnvironment, programYear,
};
