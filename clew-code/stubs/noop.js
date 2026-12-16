const noopFn = function () {
  return undefined;
};
const noopProxy = new Proxy(noopFn, {
  get(_target, prop) {
    if (prop === Symbol.toPrimitive) return () => '';
    if (prop === 'then') return undefined;
    if (prop === '__esModule') return true;
    return noopProxy;
  },
  apply() {
    return noopProxy;
  },
  construct() {
    return noopProxy;
  },
});

export default noopProxy;
export const noop = noopFn;
