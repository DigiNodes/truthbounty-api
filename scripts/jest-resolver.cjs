// multiformats exposes ESM entry points only. Resolve those exports for SWC's
// existing JavaScript transform without selecting ESM builds for Jest itself.
module.exports = (request, options) =>
  options.defaultResolver(
    request,
    request === 'multiformats' || request.startsWith('multiformats/')
      ? { ...options, conditions: [...(options.conditions ?? []), 'import'] }
      : options,
  );
