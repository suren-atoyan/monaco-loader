/**
 * checks whether the value is a plain object (`{}` or `Object.create(null)`);
 * instances of classes (e.g. a `TrustedTypePolicy`), arrays and functions are not
 * @param {*} value
 * @return {boolean}
 */
function isPlainObject(value) {
  if (({}).toString.call(value) !== '[object Object]') return false;

  const prototype = Object.getPrototypeOf(value);

  return prototype === null || prototype === Object.prototype;
}

/**
 * creates a copy of a plain object; anything else is returned as is
 * @param {*} value
 * @return {*}
 */
function clone(value) {
  return isPlainObject(value) ? merge({}, value) : value;
}

/**
 * merges `source` into `target` deeply and returns a new object;
 * neither `target` nor `source` is changed, and the result
 * shares no plain objects with `source`
 * @param {Object} target
 * @param {Object} source
 * @return {Object} - the merged object
 */
function merge(target, source) {
  const result = { ...target };

  Object.keys(source).forEach(key => {
    const value = source[key];

    result[key] = isPlainObject(value) && isPlainObject(target[key])
      ? merge(target[key], value)
      : clone(value);
  });

  return result;
}

export default merge;
