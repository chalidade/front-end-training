# Deep Dive: The TypeScript Type System, Structural Typing, Erasure, and Soundness Holes

> Related: [12 TypeScript](../roadmap/12-typescript.md), [04 JavaScript](../roadmap/04-javascript.md).
> Other deep dives: [How V8 works](v8.md), [Module bundler from scratch](module-bundler.md)

## Opening questions

If code passes `tsc --strict`, is it safe from a `TypeError` at runtime? Why can an object from a
`Vec` class be used where a `Point` is expected, when the two know nothing about each other? Why is
`{ x: 1, y: 2, z: 3 }` rejected when written directly but accepted through a variable? Why can
Node 22 run `.ts` files without a compiler, except files that use `enum`? And why does `tsc` on a
package with 1,584 lines of code have to read more than 100,000 other lines?

## Mental model

TypeScript is **two programs that happen to be written in the same file**:

1. **A type program** run by the type checker at compile time. It proves claims about the shape of
   data, and then it's done.
2. **A JavaScript program** that's left after all type annotations are **removed** (*type erasure*).
   That's what the browser or Node runs. In this program there are no `interface`s, no generics, and
   no type checks at all.

```text
  .ts code ──► type checker ──► errors / no errors            (compile time only)
      │
      └──► strip types ──► .js code ──► runtime                (knows nothing about types)
```

Three consequences of this model:

- **Types describe shape, not origin.** Two types with the same shape can stand in for each other
  (*structural typing*), because at runtime there are no type names to compare.
- **The checker is deliberately not fully *sound*.** TypeScript's design goals explicitly list "a
  sound or provably correct type system" as a **non-goal**. Some holes are left open for convenience
  and compatibility with common JavaScript patterns.
- **Data from outside the program (JSON, `localStorage`, API responses) is never checked by types.**
  Annotations on such data are just promises.

## Detailed mechanism

### 1. Type erasure and syntax that can't be erased

Most TypeScript syntax can simply be removed: annotations, `interface`, `type`, generics, `as`,
`satisfies`. A small part produces runtime code: `enum`, `namespace`s that contain values, and
*parameter properties* in constructors (`constructor(public x: number)`). That syntax requires a
transformation, not just removal.

This difference matters in practice now. Node 22 can run `.ts` with `--experimental-strip-types`
(on without a flag since Node 23.6), and that mode only **removes** types. Syntax that needs a
transformation is rejected. TypeScript 5.8 added the `erasableSyntaxOnly` option so `tsc` reports
such syntax as an error up front.

### 2. Structural typing

A value can be assigned to type `T` if its **shape** satisfies `T`: every required property is
present with a matching type. Extra properties are fine. Type names, the originating class, and
`implements` don't count.

One exception: the **excess property check**. When a freshly written (*fresh*) object literal is
assigned straight to a type, unknown properties are treated as typos and rejected. Once that object
is stored in a variable first, it's no longer fresh, and the normal structural rules apply.

If you need a *nominal* type (for example `UserId` and `OrderId` that are both `number` but must not
be mixed up), the pattern is a **branded type**: an intersection with a fake property that only
exists at the type level.

### 3. Deliberate soundness holes

Some of the holes that hit front-end code most often:

- **Index access.** `arr[i]` has type `T`, not `T | undefined`, unless `noUncheckedIndexedAccess`
  is on (this option isn't part of `strict`).
- **Covariant arrays.** A `Cat[]` can be used as an `Animal[]`, and then another animal can be
  `push`ed into it. That's unsound because arrays are writable, but it's allowed because the pattern
  is very common in JavaScript.
- **Method bivariance.** `strictFunctionTypes` checks parameters of function-typed properties
  (`handle: (e: Event) => void`) contravariantly. But parameters in **method syntax**
  (`handle(e: Event): void`) stay bivariant, for compatibility with the DOM types and older
  libraries.
- **`any`, `as`, and `JSON.parse`.** `JSON.parse` returns `any`, and `as` tells the checker to trust
  you. Runtime validation (for example with Zod or manual checks) is the only way to close this hole.

### 4. Type-level computation has limits

Conditional types, `infer`, mapped types, and template literal types make TypeScript's type system
powerful enough for computation. Type-level recursion is limited so the checker can't run forever.
Since TypeScript 4.5, **tail-recursive** conditional types (where the recursive result is returned
directly, not wrapped) are optimized and can go about a thousand levels deep. Recursion that wraps
its result hits the limit much sooner, with error TS2589 "Type instantiation is excessively deep and
possibly infinite".

### 5. The cost of the type checker

The checker doesn't only check your code. It reads every reachable declaration file (`.d.ts`):
`lib.dom.d.ts`, React's types, the types of every dependency. `skipLibCheck: true` skips
**checking** the contents of `.d.ts` files (the types in them are still used), and that's often the
biggest saving. In large monorepos, project references and `isolatedDeclarations` split the work so
not every package is rechecked every time.

## Experiments

TypeScript 5.9.3 and Node 22.23 on Linux. All output is real. The base configuration is
`strict: true`, `target: es2022`, and `skipLibCheck: true`.

**1. What's left after compiling.**

```ts
interface User { id: number; name: string }
type Id = User["id"];
function greet(user: User, times: Id = 1): string {
  return `halo ${user.name}`.repeat(times);
}
enum Role { Admin, Guest }
export { greet, Role };
```

`tsc` produces:

```js
function greet(user, times = 1) {
    return `halo ${user.name}`.repeat(times);
}
var Role;
(function (Role) {
    Role[Role["Admin"] = 0] = "Admin";
    Role[Role["Guest"] = 1] = "Guest";
})(Role || (Role = {}));
export { greet, Role };
```

And `node --experimental-strip-types` on the same file:

```text
enum Role { Admin, Guest }
SyntaxError [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]: TypeScript enum is not supported in strip-only mode
```

`interface`, `type`, and every annotation disappear without a trace. `enum` turns into runtime code
(an object with a two-way mapping), which is why Node rejects it in strip-only mode. The same file
without the `enum` runs directly in Node 22, with no compiler.

**2. Structural typing, the excess property check, and branded types.**

```ts
interface Point { x: number; y: number }
class Vec { constructor(public x: number, public y: number, public label = "v") {} }
const p: Point = new Vec(1, 2);                 // ok: the shape matches
const raw = { x: 1, y: 2, z: 3 };
const q: Point = raw;                          // ok: a variable, not a fresh literal
const r: Point = { x: 1, y: 2, z: 3 };          // error: excess property check
type UserId = number & { readonly __brand: "UserId" };
type OrderId = number & { readonly __brand: "OrderId" };
declare function loadOrder(id: OrderId): void;
const uid = 7 as UserId;
loadOrder(uid);                                 // error: different brand
loadOrder(7);                                   // error: plain number
```

```text
structural.ts(6,32): error TS2353: Object literal may only specify known properties, and 'z' does not exist in type 'Point'.
structural.ts(11,11): error TS2345: Argument of type 'UserId' is not assignable to parameter of type 'OrderId'.
structural.ts(12,11): error TS2345: Argument of type 'number' is not assignable to parameter of type 'OrderId'.
```

`Vec` never mentions `Point`, yet it's accepted. The same `{ x, y, z }` object is accepted through a
variable (line 5) and rejected as a literal (line 6). Branded types stop two `number`s from being
mixed up, even though at runtime both are still plain numbers.

**3. Passes `strict`, still crashes.**

```ts
const scores: number[] = [10, 20];
const third: number = scores[2];                       // type number, value undefined
third.toFixed(1);

const cats: { meow(): void }[] = [];
const animals: object[] = cats;                         // covariant array
animals.push({});
cats[0].meow();

const data = JSON.parse('{"age":"30"}') as { age: number };
data.age + 1;                                           // "301", not 31

type Handler = { handle(e: MouseEvent | KeyboardEvent): void };
const h: Handler = { handle(e: MouseEvent) { e.clientX.toFixed(0); } };  // method bivariance
h.handle({ key: "a" } as KeyboardEvent);
```

```text
tsc --strict: 0 error
1. undefined → Cannot read properties of undefined (reading 'toFixed')
2. cats[0].meow is not a function
3. 301
4. Cannot read properties of undefined (reading 'toFixed')
-- dengan noUncheckedIndexedAccess
unsound.ts(2,7): error TS2322: Type 'number | undefined' is not assignable to type 'number'.
unsound.ts(8,7): error TS2532: Object is possibly 'undefined'.
```

(`dengan` = with. The actual code wraps each line in `try/catch` and `console.log` so all four
results get printed.) Four runtime bugs, zero errors from the checker. `noUncheckedIndexedAccess`
catches two of them; the other two (unvalidated JSON and method bivariance) aren't caught by any
compiler option.

**4. The limits of type-level recursion.**

```ts
// Tail-recursive: the recursive result is returned directly.
type Tuple<N extends number, Acc extends unknown[] = []> =
  Acc["length"] extends N ? Acc : Tuple<N, [...Acc, 0]>;
// Not tail-recursive: the recursive result is wrapped again.
type TupleNaive<N extends number, Acc extends unknown[] = []> =
  Acc["length"] extends N ? Acc : [0, ...TupleNaive<N, [...Acc, 0]>];

type A = Tuple<999>["length"];        // 999
type B = TupleNaive<40>["length"];    // 80
type C = TupleNaive<100>["length"];
```

```text
deep.ts(10,10): error TS2589: Type instantiation is excessively deep and possibly infinite.
```

The tail-recursive version counts to 999 without trouble. The version that wraps its result still
works for 40 but fails at 100. How you write the recursion decides how far the checker will follow.

**5. What `tsc` actually checks.**

`tsc --noEmit --extendedDiagnostics` on this repo's `@chalidade/ui` package:

```text
Files:                         283
Lines of Definitions:       108594
Lines of TypeScript:          1584
Types:                       12578
Instantiations:              45172
Check time:                  0.81s
```

And the timing with `skipLibCheck` on and off, three runs each:

```text
Check time: 0.75s Total time: 1.64s  skipLibCheck=true
Check time: 0.74s Total time: 1.59s  skipLibCheck=true
Check time: 0.95s Total time: 1.89s  skipLibCheck=true
Check time: 3.66s Total time: 4.51s  skipLibCheck=false
Check time: 3.36s Total time: 4.26s  skipLibCheck=false
Check time: 3.74s Total time: 4.68s  skipLibCheck=false
```

The hand-written code is only 1,584 lines, while the definitions read along with it are almost 70
times larger (DOM, React, and more). Turning `skipLibCheck` off makes checking about 4–5 times
slower, even though not a single line of your code changed.

## Practical implications

- **Validate all data from outside the program at runtime.** The type on the result of `fetch`,
  `JSON.parse`, or `localStorage` is just a promise. Parse it with a schema (Zod, Valibot, or a
  hand-written type guard).
- **Turn on `noUncheckedIndexedAccess`** in new projects. This repo uses it in `tsconfig.base.json`.
  It costs a few `?.` and extra checks; in return, crashes like experiment 3 are caught at compile
  time.
- **Type callbacks as function properties, not methods,** so `strictFunctionTypes` applies:
  `onSelect: (value: string) => void`, not `onSelect(value: string): void`.
- **Use branded types for IDs and units** that are all `string` or `number` but must not be mixed up.
- **Avoid syntax that can't be erased** (`enum`, `namespace`s with values, parameter properties) if
  the code will run with type stripping. Replace `enum` with an `as const` object and a literal
  union, and consider `erasableSyntaxOnly`.
- **Measure before optimizing type checking.** `--extendedDiagnostics` shows where the time goes,
  and `skipLibCheck` is usually the first and biggest win.

## Exercises

Try them before opening the answers. The answers were tested with `tsc` 5.9.3
(`--strict --lib es2022,dom`) and Node 22.

1. Which line errors, and why only one?
   ```ts
   interface Point { x: number; y: number }
   const p1: Point = { x: 1, y: 2, z: 3 };
   const o = { x: 1, y: 2, z: 3 };
   const p2: Point = o;
   ```
2. This code passes `tsc --strict`. What happens at runtime, and which option makes the checker
   catch it?
   ```ts
   const arr: number[] = [];
   const n = arr[0];
   n.toFixed();
   ```
3. Which one does the checker reject, and why do the results differ when the functions are the same?
   ```ts
   interface WithMethod { handle(e: Event): void }
   interface WithProp { handle: (e: Event) => void }
   const m: WithMethod = { handle(e: MouseEvent) { e.clientX; } };
   const q: WithProp = { handle: (e: MouseEvent) => { e.clientX; } };
   ```
4. `color.ts` contains `enum Color { Red, Green }` followed by `console.log(Color.Green)`. What
   happens when you run it with `node --experimental-strip-types color.ts`? Which `tsc` option
   catches the problem earlier?
5. Given `type UserId = number & { readonly __brand: "UserId" }` and `function getUser(id: UserId)`,
   does `getUser(42)` compile? What is `typeof id` inside `getUser` at runtime?

::: details Answers
1. **Only `p1` errors** (`TS2353: Object literal may only specify known properties, and 'z' does not
   exist in type 'Point'`). An object literal assigned directly is still *fresh*, so the excess
   property check applies. `o` was stored in a variable first, so the normal structural rule applies:
   the extra `z` property is fine.
2. **At runtime it throws `TypeError: Cannot read properties of undefined (reading 'toFixed')`.**
   Without extra options, `arr[0]` has type `number`, not `number | undefined`. With
   `noUncheckedIndexedAccess`, the checker reports `TS18048: 'n' is possibly 'undefined'`. The option
   is not part of `strict`, so you have to turn it on yourself.
3. **Only `q` is rejected** (`TS2322: Type '(e: MouseEvent) => void' is not assignable to type
   '(e: Event) => void'`). For function-typed properties, `strictFunctionTypes` checks parameters
   contravariantly: a handler that only accepts `MouseEvent` is not safe to call with any `Event`.
   With method syntax, parameters stay bivariant, so `m` passes even though it is just as unsafe.
4. **Node refuses the file** with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX: TypeScript enum is not supported
   in strip-only mode`. An `enum` produces a runtime object, so it cannot simply be erased.
   `tsc --erasableSyntaxOnly` reports `TS1294: This syntax is not allowed when 'erasableSyntaxOnly'
   is enabled`. Replace it with an `as const` object plus a union type.
5. **`getUser(42)` is rejected** (`TS2345: Argument of type 'number' is not assignable to parameter
   of type 'UserId'`), while `getUser(42 as UserId)` passes. At runtime, `typeof id` is still
   `"number"`: the `__brand` property only exists at the type level and disappears with type
   erasure. That is why the cast to a branded type should live in a single function that actually
   validates the value.
:::

## Primary sources

- [TypeScript Design Goals](https://github.com/microsoft/TypeScript/wiki/TypeScript-Design-Goals)
  (including the non-goal about soundness)
- [TypeScript Handbook: Type Compatibility](https://www.typescriptlang.org/docs/handbook/type-compatibility.html)
- [TSConfig: `strictFunctionTypes`](https://www.typescriptlang.org/tsconfig/#strictFunctionTypes),
  [`noUncheckedIndexedAccess`](https://www.typescriptlang.org/tsconfig/#noUncheckedIndexedAccess),
  [`skipLibCheck`](https://www.typescriptlang.org/tsconfig/#skipLibCheck), and
  [`erasableSyntaxOnly`](https://www.typescriptlang.org/tsconfig/#erasableSyntaxOnly)
- [TypeScript 4.5 release notes: tail-recursion elimination on conditional types](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-5.html)
- [Node.js: Modules: TypeScript (type stripping)](https://nodejs.org/api/typescript.html)
- [TypeScript wiki: Performance](https://github.com/microsoft/TypeScript/wiki/Performance)
