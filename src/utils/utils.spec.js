import deepMerge from './deepMerge';
import makeCancelable, { CANCELATION_MESSAGE } from './makeCancelable';

describe('deepMerge', () => {
  test('merges nested plain objects', () => {
    const target = { paths: { vs: 'a', other: 'b' }, flag: true };
    const source = { paths: { vs: 'c' }, 'vs/nls': { availableLanguages: { '*': 'de' } } };

    expect(deepMerge(target, source)).toEqual({
      paths: { vs: 'c', other: 'b' },
      flag: true,
      'vs/nls': { availableLanguages: { '*': 'de' } },
    });
  });

  test('changes neither the target nor the source', () => {
    const target = { paths: { vs: 'a' } };
    const source = { paths: { other: 'b' }, nested: { deep: { value: 1 } } };
    const targetCopy = JSON.parse(JSON.stringify(target));
    const sourceCopy = JSON.parse(JSON.stringify(source));

    deepMerge(target, source);

    expect(target).toEqual(targetCopy);
    expect(source).toEqual(sourceCopy);
  });

  test('shares no plain objects with the source', () => {
    const source = { nested: { deep: { value: 1 } } };

    const result = deepMerge({}, source);
    source.nested.deep.value = 2;

    expect(result.nested.deep.value).toBe(1);
    expect(result.nested).not.toBe(source.nested);
  });

  test('keeps arrays, functions and instances of classes as they are', () => {
    class Policy {}
    const policy = new Policy();
    const list = [1, 2];
    const fn = () => {};

    const result = deepMerge({ policy: {}, list: [3], fn: () => {} }, { policy, list, fn });

    expect(result.policy).toBe(policy);
    expect(result.list).toBe(list);
    expect(result.fn).toBe(fn);
  });
});

describe('makeCancelable', () => {
  test('resolves with the original value', async () => {
    const value = { editor: {} };

    await expect(makeCancelable(Promise.resolve(value))).resolves.toBe(value);
  });

  test('rejects with the original reason', async () => {
    const reason = new Error('failed');

    await expect(makeCancelable(Promise.reject(reason))).rejects.toBe(reason);
  });

  // A reaction without a rejection handler creates a promise that rejects on its own:
  // the caller handles the failure and still gets an "unhandled rejection" for it.
  test('every reaction to the original promise handles a rejection', async () => {
    const promise = Promise.reject(new Error('failed'));
    const then = jest.spyOn(promise, 'then');

    await makeCancelable(promise).catch(() => {});

    expect(then).toHaveBeenCalled();
    then.mock.calls.forEach(([, onRejected]) => {
      expect(onRejected).toBeInstanceOf(Function);
    });
  });

  test('rejects with the cancelation object when canceled before the resolution', async () => {
    const promise = makeCancelable(Promise.resolve({ editor: {} }));
    promise.cancel();

    await expect(promise).rejects.toBe(CANCELATION_MESSAGE);
    expect(CANCELATION_MESSAGE).toEqual({
      type: 'cancelation',
      msg: 'operation is manually canceled',
    });
  });

  test('rejects with the original reason when canceled and the promise fails', async () => {
    const reason = new Error('failed');
    const promise = makeCancelable(Promise.reject(reason));
    promise.cancel();

    await expect(promise).rejects.toBe(reason);
  });
});
