# Deep Dive: The Event Loop

> Related: [04 JavaScript](../roadmap/04-javascript.md), [16 Performance](../roadmap/16-performance.md)

## Opening question

Why can an `await` inside a click handler make the UI feel slow? Why does an animation stutter even
though "the JavaScript is async"? Why is `setTimeout(fn, 0)` never really 0 ms?

## Mental model

In the browser, JavaScript runs on **a single main thread** that is also used for style, layout, and
paint. The event loop is the algorithm that decides **what work runs next** on that thread. One turn,
simplified:

```
1. Take ONE task from one of the task queues (the browser picks) → run it to completion
2. Run ALL microtasks until the queue is empty (including microtasks added along the way)
3. If it's time to render (usually ~16.7 ms on a 60 Hz screen):
     a. run requestAnimationFrame callbacks
     b. style → layout → paint (composite happens on another thread)
4. If there's idle time left: requestIdleCallback
5. Repeat
```

Key consequences:
- **Tasks** (`setTimeout`, user events, `postMessage`, I/O) run one at a time, and rendering can happen between them.
- **Microtasks** (`Promise.then`, code after `await`, `queueMicrotask`, `MutationObserver`) are drained completely before the browser may render. A microtask that keeps scheduling microtasks will **freeze the page**. A task that schedules tasks won't.
- **rAF** runs right before rendering, so it's the best place to write to the DOM/styles for animation.

## Detailed mechanism

- There are **multiple task queues** (for example user input, timers, networking). The spec lets the
  browser choose which queue to prioritize. Chrome prioritizes input to stay responsive.
- `setTimeout` is clamped to at least 4 ms after 5 levels of nesting, and in background tabs it can be
  throttled to 1 second or more.
- `await x` is equivalent to `Promise.resolve(x).then(continuation)`, so code after `await` is a microtask.
- The render step can be skipped if there are no visual changes or if the browser decides the frame
  isn't needed (a hidden tab).
- A **long task** is a task over 50 ms. While a long task runs, user input waits → poor INP.

## Experiments

1. **Execution order.** Run this in the console and explain the result:
   ```js
   setTimeout(() => console.log("timeout"));
   requestAnimationFrame(() => console.log("rAF"));
   Promise.resolve().then(() => console.log("microtask"));
   console.log("sync");
   ```
   Repeat it 10 times. Why does the position of `rAF` relative to `timeout` change?
2. **Microtasks block rendering.** Compare:
   ```js
   function loopTask() { setTimeout(loopTask); }          // the page stays responsive
   function loopMicro() { queueMicrotask(loopMicro); }    // the page freezes (save your work first!)
   ```
3. **Breaking up a long task.** Process 1 million items in one loop, then split it into 5 ms chunks with
   `await scheduler.yield()` (or `setTimeout` as a fallback). Record both in the Performance panel and
   compare the long tasks.

## Practical implications

- For heavy work after a click: show feedback first, then *yield* before continuing, so the browser gets a chance to paint.
- Don't read layout (`getBoundingClientRect`) in between style writes in a loop. It forces synchronous layout.
- For JS-driven animation, use `requestAnimationFrame`, not `setInterval`.
- For computation over ~50 ms, move it to a Web Worker.

## Exercises

Try them before opening the answers. Every exercise runs in the browser console. The results in the
answers were measured in Chromium 158.

1. Write down the output order of this code:
   ```js
   console.log("A");
   setTimeout(() => console.log("B"));
   Promise.resolve().then(() => {
     console.log("C");
     setTimeout(() => console.log("D"));
     queueMicrotask(() => console.log("E"));
   });
   console.log("F");
   ```
2. In what order are the numbers printed?
   ```js
   async function f() { console.log(1); await null; console.log(2); }
   f();
   console.log(3);
   ```
3. A click handler runs `button.textContent = "Loading..."`, then a 300 ms synchronous calculation,
   then `button.textContent = "Done"`. Does the user ever see "Loading..."? How do you fix it without
   moving the calculation to a worker?
4. A function schedules itself again with `setTimeout(tick, 0)` ten times in a row. What gap between
   calls do you expect, and is it the same from start to finish?
5. `setTimeout(fn, 0)` is scheduled, then code queues a microtask that keeps queueing new microtasks
   for 200 ms. When does `fn` run? What happens if the microtask chain never stops?

::: details Answers
1. **`A F C E B D`.** `A` and `F` are synchronous. Once the script finishes, all microtasks are
   drained: `C` runs and queues microtask `E`, which is drained too before the next task. Only then
   do the timer tasks run in the order they were scheduled: `B` first, because it was scheduled
   before `D`.
2. **`1 3 2`.** The body of an `async` function runs synchronously up to the first `await`. The code
   after `await` becomes a microtask, so `console.log(3)` runs first.
3. **No.** The browser can only render between tasks, and the handler has not finished. Measured
   with a `requestAnimationFrame` loop: during the 300 ms synchronous block there was not a single
   frame (0 rAF callbacks). By the next render the text is already "Done". The fix: after changing
   the text, give the browser a chance to paint before continuing, for example
   `await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))` or
   `await scheduler.yield()`, then split the calculation into small chunks.
4. **The first few calls are almost 0 ms apart, then about 4 ms.** Measured:
   `0.1 0.0 0.0 0.0 0.0 0.0 4.2 4.2 5.6 4.1` ms. Once timers are nested more than five levels deep,
   the HTML spec requires a minimum delay of 4 ms. In a background tab the delay can be much longer.
5. **`fn` only runs after about 200 ms** (measured 201 ms), because the microtask queue must be empty
   before the event loop may take the next task. If the chain never stops, timers, click events, and
   rendering never get a turn, and the page freezes. A `setTimeout` chain does not have this problem,
   because each call is a separate task.
:::

## Primary sources

- [HTML Standard: Event loops](https://html.spec.whatwg.org/multipage/webappapis.html#event-loops)
- Jake Archibald, *In The Loop* (JSConf.Asia 2018)
- [web.dev: Optimize long tasks](https://web.dev/articles/optimize-long-tasks)
