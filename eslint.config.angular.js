// @ts-check
const tseslint = require('typescript-eslint');
const rootConfig = require('./eslint.config.js');

/** @param {'app' | 'admin' | 'core' | 'models'} prefix */
module.exports = function angularConfig(prefix) {
	const application = prefix === 'app' || prefix === 'admin';
	const folder = 'santashop-' + prefix;
	const project = [folder + (application ? '/tsconfig.app.json' : '/tsconfig.lib.json'), folder + '/tsconfig.spec.json'];
	if (application) project.push('tsconfig.storybook.json');

	return tseslint.config(...rootConfig, {
		files: ['**/*.ts'],
		languageOptions: { parserOptions: { project } },
		rules: {
			'@angular-eslint/component-selector': ['error', { type: 'element', prefix, style: 'kebab-case' }],
			'@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix, style: 'camelCase' }],
		},
	});
};
