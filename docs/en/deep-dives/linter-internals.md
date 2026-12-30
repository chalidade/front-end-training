# Deep Dive: Linters and Formatters from the Inside, ASTs, Visitors, and Autofix

> Related: [10 Linters & Formatters](../roadmap/10-linters-formatters.md), [12 TypeScript](../roadmap/12-typescript.md).
> Other deep dives: [A module bundler from scratch](module-bundler.md), [The TypeScript type system](typescript-type-system.md)

## Opening question

How does ESLint know that `console` in one file is the global object, while in another it is a local
variable with the same name? If two rules fix code in opposite directions, does `eslint --fix` loop
forever? Why can Prettier reformat already tidy code without changing anything? And when linting
feels slow, can you trust the numbers from `TIMING=1` to point at the guilty rule?

## Mental model

**Linters and formatters both work on an AST (abstract syntax tree), but in opposite directions.** A
linter reads the AST to find patterns, then (when it can) patches the source **text**. A formatter
throws away almost all style information from the original text, then **reprints** the whole file
from the AST.

```text
                 ┌───────────── ESLint ──────────────┐
  source text ─► │ parse ─► AST + scope ─► traverse  │ ─► reports + fixes (text range → new text)
                 │            rule visitors called   │        └─► apply, then lint again (≤ 10 times)
                 └───────────────────────────────────┘
                 ┌──────────── Prettier ─────────────┐
  source text ─► │ parse ─► AST ─► doc (group, line, │ ─► new text, shape decided by printWidth
                 │                  indent) ─► print │
                 └───────────────────────────────────┘
```

Three consequences:

1. **An ESLint rule reads nodes, not text.** It registers functions for specific node types
   (visitors), and ESLint calls them while walking the tree. Questions like "what does this variable
   refer to" are answered by scope analysis, not by string search.
2. **Autofix is text replacement on a given range**, after which the file is linted again. That is
   why order and interaction between rules matter.
3. **Prettier is idempotent because it does not patch.** It produces output from the AST alone, so
   input with the same AST always gives the same output.

## Detailed mechanism

### 1. Parsing into ESTree

ESLint uses the `espree` parser by default. Other parsers (such as `@typescript-eslint/parser`) can be
used as long as they produce an AST in the same **ESTree** format. Each node has a `type`
(`CallExpression`, `Identifier`, and so on), its children, and a `range` (start and end positions in
the text). That `range` is what autofix uses to know which part of the text to replace.

### 2. Traversal and visitors

ESLint walks the tree depth-first. Each rule returns an object of functions keyed by node name
(`Identifier`), node name plus `:exit` (called when leaving the node), or a CSS-like **selector** such
as `CallExpression[callee.object.name='console']`. All active rules share a single traversal, so
adding rules does not add tree walks.

### 3. Scope analysis

Before traversal, `eslint-scope` builds a list of scopes (global, module, function, block) with every
declaration and reference. Inside a rule, `context.sourceCode.getScope(node)` returns the scope at
that node. Each reference has `resolved`: the variable it refers to, or `null` if no declaration was
found in the file (meaning it is global). Rules such as `no-undef` and `no-unused-vars` are built
entirely on this data.

### 4. Autofix and the pass limit

A fix is a `{ range, text }` object. ESLint collects fixes from every rule, drops those whose ranges
overlap, applies the rest, then lints the result again. This repeats until there are no more fixes or
10 passes have run. When a pass's output equals an earlier pass's output, newer ESLint versions detect
the circular fixes, stop, and emit an `ESLintCircularFixesWarning`.

### 5. Prettier's doc printer

Prettier turns the AST into an intermediate structure called a *doc*: pieces of text wrapped in
commands such as `group`, `indent`, `line`, and `softline`. The printer tries to print each `group` on
one line. If it does not fit within `printWidth`, the `line`s inside that group become line breaks.
Almost all style from the original code is discarded, except things kept on purpose such as blank
lines between statements and comment contents.

### 6. Reading `TIMING`

`TIMING=1 eslint` adds up the time spent inside each rule's visitors. When several rules share cached
analysis, such as the newer `react-hooks` rules built on the React Compiler's analysis, the first rule
that triggers the analysis is recorded as paying its whole cost.

## Experiment

All experiments use ESLint 10.14, espree 11.2, and Prettier 2.8 as installed in this repo, through the
`Linter` API and `prettier.format` on Node 22.

### The AST of one line of code

```js
const total = items.map(x => x.price).reduce((a, b) => a + b, 0)
console.log(total)
```

```text
Program [0,84]
  VariableDeclaration [0,64]
    VariableDeclarator [6,64]
      Identifier (total) [6,11]
      CallExpression [14,64]
        MemberExpression [14,44]
          CallExpression [14,37]
            MemberExpression [14,23]
              Identifier (items) [14,19]
              Identifier (map) [20,23]
            ArrowFunctionExpression [24,36]
  ... total 29 nodes
```

Two lines of code produce 29 nodes. `.reduce(...)` is the outermost `CallExpression`, and `.map(...)`
sits inside its `callee`. The human reading order (left to right) differs from the tree structure
(outside in).

### A custom rule with a selector, scope, and a fix

```js
const noConsoleLog = {
  meta: { type: "suggestion", fixable: "code", messages: { avoid: "Hindari console.log; pakai logger." } },
  create(context) {
    return {
      "CallExpression[callee.object.name='console'][callee.property.name='log']"(node) {
        const scope = context.sourceCode.getScope(node);
        const ref = scope.references.find((r) => r.identifier.name === "console");
        if (ref.resolved) return; // a local console, not the global one
        context.report({ node, messageId: "avoid", fix: (f) => f.replaceText(node.callee, "logger.info") });
      },
    };
  },
};
```

```text
== lint messages
  1:65 semi: Missing semicolon. (fixable)
  2:1 demo/no-console-log: Hindari console.log; pakai logger. (fixable)
  2:19 semi: Missing semicolon. (fixable)
== rule trace
  selector hit at line 2
    console resolved to: global (unresolved)
== shadowed console  (const console = { log() {} }; console.log(1);)
  messages: 0 | selector hit at line 2 / console resolved to: local variable
== verifyAndFix: fixed=true remaining=0
const total = items.map(x => x.price).reduce((a, b) => a + b, 0);
logger.info(total);
```

The selector matches in both cases, but the scope data tells them apart. In the second file `console`
is a local variable, so the rule stays quiet. Searching the text for `console.log` cannot make this
distinction.

### Two rules that undo each other's fixes

Rule A turns the literal `"a"` into `"b"`, and rule B turns `"b"` back into `"a"`.

```text
== conflicting fixes: lint passes=3 output="x = \"a\";\n" remaining=1
(node) ESLintCircularFixesWarning: Circular fixes detected while fixing text.
It is likely that you have conflicting rules in your configuration.
```

ESLint does not loop 10 times. After three passes (original, `"b"`, back to `"a"`) it recognises an
output it has already seen, stops, and warns. The file returns to its original form with one report
left.

### Prettier reprints rather than patches

```text
input:  const   total=items.map( x=>x.price ).reduce((a,b)=>a+b,0)
        console.log( total )
output: const total = items.map((x) => x.price).reduce((a, b) => a + b, 0);
        console.log(total);
idempotent: true
```

`printWidth` decides when a `group` breaks:

```text
printWidth 80:
const result = someFunction(
  argumentNumberOne,
  argumentNumberTwo,
  argumentNumberThree
);
printWidth 100:
const result = someFunction(argumentNumberOne, argumentNumberTwo, argumentNumberThree);
```

Formatting Prettier's output again produces identical text. The same line prints as one line or four
purely because of `printWidth`, not because of how it was originally written.

### `TIMING` on this repo's `ui` package

```text
$ TIMING=8 eslint packages/ui/src
Rule                              | Time (ms) | Relative
react-hooks/static-components     |   757.545 |    89.8%
@typescript-eslint/no-unused-vars |    28.346 |     3.4%
react-hooks/rules-of-hooks        |    20.757 |     2.5%

$ TIMING=3 eslint packages/ui/src --rule 'react-hooks/static-components: off'
Rule                              | Time (ms) | Relative
react-hooks/use-memo              |   554.404 |    86.6%
react-hooks/rules-of-hooks        |    26.469 |     4.1%
@typescript-eslint/no-unused-vars |    25.947 |     4.1%

total time: all rules 1459–1492 ms, without static-components 1485–1575 ms
```

Turning off the "most expensive" rule does not speed up linting at all. Its cost moves straight to
`react-hooks/use-memo`, the next rule that uses the same React Compiler analysis. `TIMING` shows who
triggered the work, not what you can remove to save time.

## Practical implications

- **Split the jobs: Prettier for style, ESLint for bugs.** Turn off style rules in ESLint (as
  [`@chalidade/eslint-config`](../toolkit/eslint-config.md) does) so the two do not patch each other.
- **Write custom rules on the AST and scope, not with regexes.** With selectors and
  `sourceCode.getScope`, a rule is not fooled by shadowed names, comments, or strings.
- **Make fixes safe and narrow.** Replace the smallest range possible. When a change could alter
  behaviour, use `suggest` (a fix a human must choose) instead of `fix`.
- **If you see `ESLintCircularFixesWarning`, look for two conflicting rules** in the config rather
  than running `--fix` repeatedly.
- **Measure total time before disabling a rule because of `TIMING`.** Shared analysis moves to another
  rule. What saves time is turning off the whole group of rules, or limiting which files get linted.
- **Use AST Explorer** to see the tree shape and try selectors before writing a rule.

## Exercises

Try them before opening the answers. The answers were tested with ESLint's `Linter` API and
`prettier.format`, as installed in this repo.

1. A rule registers `CallExpression` and `CallExpression:exit`, and logs the `callee` name on each
   call. What is the log order for the code `f(g(h(x)));`?
2. With the `no-unused-vars` rule, is the following code reported? Why?

   ```js
   let a = 1;
   function f() { a = 2; }
   f();
   ```

3. Rule A replaces the whole statement `foo(9);` with `bar(9);`. Rule B replaces the literal `9` with
   `2`. Both are on during `--fix`. What is the final result, and how many times is the file linted?
4. What does Prettier output (parser `babel`, default options) for the input below? Which parts of
   the original text are kept?

   ```js
   const x = (1 + 2) * 3
   const y = (a)



   // note
   const z = 'hi'
   ```

5. A rule reports with `suggest` (not `fix`) to rename `foo` to `bar`. What happens to the code
   `foo();` when `eslint --fix` runs?

::: details Answers
1. **`enter f`, `enter g`, `enter h`, `exit h`, `exit g`, `exit f`.** The depth-first traversal goes
   from the outermost call to the innermost, then `:exit` runs in reverse order. Use `:exit` when a
   rule needs to see a node's whole contents first, for example to count something inside a
   function.
2. **Yes: `'a' is assigned a value but never used.`** Writing to a variable is not "using" it. Scope
   data records each reference as a read or a write, and `a` is only ever written. A text search
   would see `a` twice and treat it as used.
3. **The result is `bar(2);`, after 3 lint runs.** In the first pass, both fixes are reported with
   overlapping ranges `[0,7]` and `[4,5]`, so only fix A is applied. The second pass sees `bar(9);`,
   and fix B can now be applied. The third pass finds no more fixes. Overlapping fixes are not lost,
   only deferred to the next pass.
4. **Output:**

   ```js
   const x = (1 + 2) * 3;
   const y = a;

   // note
   const z = "hi";
   ```

   The parentheses in `(1 + 2)` stay because they change the meaning, while `(a)` loses them because
   they do not. Three blank lines become one, because Prettier only keeps *whether* there was a blank
   line. The comment stays, and single quotes become double quotes.
5. **Nothing changes.** Tested: `fixed` is `false` and the output stays `foo();`. The report is still
   there, with one suggestion a human can pick in the editor. `--fix` only applies `fix`, because
   suggestions are meant for changes that could alter behavior.
:::

## Primary sources

- [ESLint: Custom rules](https://eslint.org/docs/latest/extend/custom-rules) and
  [Selectors](https://eslint.org/docs/latest/extend/selectors)
- [ESLint: Scope Manager](https://eslint.org/docs/latest/extend/scope-manager-interface)
- [ESLint: Circular fixes](https://eslint.org/docs/latest/use/troubleshooting/circular-fixes) and
  [Profile rule performance](https://eslint.org/docs/latest/extend/custom-rules#profile-rule-performance)
- [ESTree spec](https://github.com/estree/estree)
- [Prettier: Rationale](https://prettier.io/docs/rationale) and
  [Option philosophy](https://prettier.io/docs/option-philosophy)
- Philip Wadler, [*A prettier printer*](https://homepages.inf.ed.ac.uk/wadler/papers/prettier/prettier.pdf),
  the basis of the doc printer algorithm
- [AST Explorer](https://astexplorer.net/)
