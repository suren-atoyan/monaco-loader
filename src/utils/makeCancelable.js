// The source (has been changed) is https://github.com/facebook/react/issues/5465#issuecomment-157888325

const CANCELATION_MESSAGE = {
  type: 'cancelation',
  msg: 'operation is manually canceled',
};

function makeCancelable(promise) {
  let hasCanceled_ = false;

  const wrappedPromise = new Promise((resolve, reject) => {
    // both outcomes are handled on one chain: a second, separate chain
    // would reject on its own and surface as an unhandled rejection
    promise.then(
      val => hasCanceled_ ? reject(CANCELATION_MESSAGE) : resolve(val),
      reject,
    );
  });

  return (wrappedPromise.cancel = () => (hasCanceled_ = true), wrappedPromise);
}

export { CANCELATION_MESSAGE };
export default makeCancelable;
