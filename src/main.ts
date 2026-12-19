import { runAction } from './lib/actions.ts';
import { toolEnv } from './lib/exec.ts';
import { readConfig } from './config.ts';
import { run } from './run.ts';

await runAction(async (rt) => {
  const config = readConfig(rt.inputs, rt.env);
  rt.mask(config.token);
  const { outputs, failure } = await run(config, { log: rt.log, env: toolEnv() });
  if (failure) {
    rt.setOutputs(outputs);
    throw new Error(failure);
  }
  return outputs;
});
