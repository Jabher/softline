import { readFile } from 'node:fs/promises';
import { exec } from '@here.build/arrival';
import { schemaCapability } from '@here.build/arrival/capabilities/schema';
import { tagToJsonSchema } from '@here.build/arrival/schema-tag';

const program = await readFile(new URL('../programs/procurement-structure.schema.scm', import.meta.url), 'utf8');
const [tag] = await exec(program, { capabilities: [schemaCapability] });
const schema = tagToJsonSchema(tag);
if (schema.type !== 'object' || !schema.properties) throw new Error('Arrival did not produce an object schema');
process.stdout.write(`${JSON.stringify({ $schema: 'http://json-schema.org/draft-07/schema#', ...schema }, null, 2)}\n`);
