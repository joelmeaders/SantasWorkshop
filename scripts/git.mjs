import { execFileSync } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path';

// Keep the operator's Git installation, but never resolve Git from a checkout or relative PATH entry.
const root = resolve(import.meta.dirname, '..');
function findGit() {
	const executable = process.platform === 'win32' ? 'git.exe' : 'git';
	for (const directory of (process.env.PATH ?? '').split(delimiter)) {
		if (!isAbsolute(directory)) continue;
		try {
			const file = realpathSync(join(directory, executable));
			const path = relative(root, file);
			if (!isAbsolute(path) && !path.startsWith('..' + sep)) continue;
			accessSync(file, constants.X_OK);
			if (statSync(file).isFile()) return file;
		} catch {
			// A PATH entry can be missing, inaccessible or contain no Git installation.
		}
	}
	throw new Error('Git must be installed outside the checkout in an absolute PATH directory.');
}

let executable;
export function runGit(args) {
	executable ??= findGit();
	return execFileSync(executable, args, { encoding: 'utf8' });
}
