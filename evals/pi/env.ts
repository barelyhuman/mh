// Your own pi extensions are left out and the model is pinned, so results don't
// depend on your setup. Override with PLANFLOW_PI_ARGS.
process.env['PLANFLOW_PI_ARGS'] ??= '--no-extensions --provider cloudflare-workers-ai --model @cf/zai-org/glm-5.3'
delete process.env['PLANFLOW_AGENT']
