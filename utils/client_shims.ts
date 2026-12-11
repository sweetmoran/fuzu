const noopSpan = {
  setAttribute: () => {},
  setAttributes: () => {},
  setStatus: () => {},
  recordException: () => {},
  updateName: () => {},
  end: () => {},
};

const noopTracer = {
  // OpenTelemetry startActiveSpan accepts (name, fn) or (name, options, fn) or (name, options, ctx, fn)
  startActiveSpan: (...args: unknown[]) => {
    const fn = args[args.length - 1];
    if (typeof fn === "function") {
      return fn(noopSpan);
    }
    return noopSpan;
  },
};

export const SpanStatusCode = { UNSET: 0, OK: 1, ERROR: 2 };
export const trace = {
  getActiveSpan: () => null,
  getTracer: () => noopTracer,
};
export const renderToString = () => "";
export default renderToString;
