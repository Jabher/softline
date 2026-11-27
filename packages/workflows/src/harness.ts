import { EnvCapability, exec, type ExecOptions } from '@here.build/arrival';
import { z } from 'zod';

type WorkflowConsumer = (fn: (input: unknown) => Promise<unknown>) => Promise<void>;
const harnessCapability = EnvCapability.define('forge/workflow-harness', {
  configuration: { workflowConsumer: z.custom<WorkflowConsumer>(value => typeof value === 'function') },
  symbols: (symbol, s) => ({
    'workflow/use': symbol.rosetta`workflow/use: keep the exported Scheme callable in its live host invocation`(
      { input: [s.procedure()], output: [s.undefinedResult] },
      async function (fn) { await this.configuration.workflowConsumer(async input => { const value = await fn(input); if (typeof value !== 'object' || value === null || !('arrival/toJS' in value) || typeof value['arrival/toJS'] !== 'function') throw new Error('Expected Scheme result'); return value['arrival/toJS'](); }); return undefined; }),
  }),
});

/** The callback's region stays open until the JS test/eval consumer has finished. */
export async function withWorkflow(program: string, options: ExecOptions, consumer: WorkflowConsumer): Promise<void> {
  await exec(`(workflow/use (begin ${program}\n))`, {
    ...options,
    capabilities: [...(options.capabilities ?? []), harnessCapability],
    config: { ...options.config, workflowConsumer: consumer },
  });
}
