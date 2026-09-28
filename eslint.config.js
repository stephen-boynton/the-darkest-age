import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**'] },
  ...tseslint.configs.recommended,
  { files: ['src/**/*.ts'], rules: {
    'no-restricted-globals': ['error', { name: 'Date', message: 'Rules and Session must be deterministic.' }],
    'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use the battle RNG.' }]
  } },
  { files: ['src/rules/**/*.ts', 'src/session/**/*.ts', 'src/sim/**/*.ts'], rules: {
    'no-restricted-globals': ['error', 'Date', 'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', 'clearImmediate'],
    'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use the battle RNG.' }],
    'no-restricted-syntax': ['error', { selector: "NewExpression[callee.name='Date']", message: 'Rules, Session and Sim must be deterministic.' }, { selector: "NewExpression[callee.name='Promise']", message: 'Rules, Session and Sim must stay synchronous.' }]
  } }
);
