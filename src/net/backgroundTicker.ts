/**
 * Calls `onTick` roughly 60 times a second from a Web Worker timer. Browsers stop
 * requestAnimationFrame and throttle main-thread timers in hidden tabs, but not worker timers,
 * so this keeps the authoritative multiplayer host simulating while its tab is in the background.
 */
export function startBackgroundTicker(onTick: () => void): () => void {
  let url = "";
  try {
    url = URL.createObjectURL(
      new Blob(["setInterval(() => postMessage(0), 1000 / 60)"], { type: "text/javascript" })
    );
    const worker = new Worker(url);
    worker.onmessage = onTick;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    // Workers unavailable: throttled main-thread timers still beat a frozen match
    if (url) URL.revokeObjectURL(url);
    const timer = setInterval(onTick, 1000 / 60);
    return () => clearInterval(timer);
  }
}
