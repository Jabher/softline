import assert from 'node:assert/strict';
import { EnvCapability, exec } from '@here.build/arrival';
import { z } from 'zod';

const capability = EnvCapability.define('repro/export-configuration', {
  configuration: { prefix: z.string() },
  symbols: (symbol, s) => ({
    'repro/prefix': symbol.rosetta`repro/prefix: read this run's configuration`(
      { input: [], output: [s.string] },
      function () { return this.configuration.prefix; },
    ),
  }),
});
const options = { capabilities: [capability], config: { prefix: 'hello:' } };

// Control: same capability and configuration inside exec work.
const direct = await exec('(string-append (repro/prefix) "world")', options);
assert.equal(direct.at(-1), 'hello:world');
console.log('Control passed: configuration is present inside exec.');

// Regression: export a Scheme lambda, then invoke it as an async JS function.
const values = await exec('(lambda (name) (string-append (repro/prefix) name))', options);
const fn = values.at(-1);
assert.equal(typeof fn, 'function');
// Intentionally uncaught: fails on the affected runtime, passes after the fix.
assert.equal(await fn('world'), 'hello:world');
console.log('Export passed: configuration survived the JS round trip.');
