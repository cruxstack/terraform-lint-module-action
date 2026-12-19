import { runAction } from './lib/actions.js';
import { toolEnv } from './lib/exec.js';
import { readConfig } from './config.js';
import { run } from './run.js';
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
