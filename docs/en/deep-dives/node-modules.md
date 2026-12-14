# Deep Dive: Inside `node_modules`, Hoisting, Phantom Dependencies, and the pnpm Store

> Related: [06 Package Managers](../roadmap/06-package-managers.md), [09 Build Tools](../roadmap/09-build-tools.md).
> Other deep dives: [A module bundler from scratch](module-bundler.md)

## Opening question

A project has a single dependency, `express`. Why does `require("debug")` work when `debug` is not in
`package.json`? Why does the same code fail after switching to pnpm? Why can one project end up with
four copies of the same `debug` version? And if pnpm puts every package in a long `.pnpm` folder, how
does Node still find it?

## Mental model

**A package manager does not change how Node looks up modules. It only arranges the folders so that
the lookup finds the right version.** Node uses one simple rule: start from the folder of the file
calling `require`, look for `node_modules/<name>`, then go up one folder and repeat until the root.
Every difference between npm and pnpm comes from how each arranges folders for that rule.

```text
  npm (hoisting, flat)                        pnpm (isolated, symlinks)
  node_modules/                               node_modules/
  ├── express/                                ├── express ─► .pnpm/express@4.21.2/node_modules/express
  ├── debug/        ← belongs to express,     └── .pnpm/
  │                   but the app can see it       ├── express@4.21.2/node_modules/
  ├── body-parser/                                  │   ├── express/   (hardlinked from the store)
  └── ... 64 more                                   │   ├── debug ─► ../../debug@2.6.9/node_modules/debug
                                                    │   └── ... only express's dependencies
                                                    └── debug@2.6.9/node_modules/debug/
```

As a result:

1. **npm flattens the dependency tree** (hoisting) to reduce duplication. The side effect is that
   application code can `require` packages it never declared: a **phantom dependency**.
2. **pnpm only puts direct dependencies in the top-level `node_modules`.** Each package "sees" only
   its own dependencies, through symlinks. Phantom dependencies fail immediately.
3. **pnpm stores file contents once in a global content-addressable store**, then hardlinks them into
   each project. A second project using the same version copies nothing.

## Detailed mechanism

### 1. Node's resolution algorithm

For `require("debug")` from `/app/src/index.js`, Node tries `/app/src/node_modules/debug`,
`/app/node_modules/debug`, `/node_modules/debug`, and so on. `require.resolve.paths("x")` prints this
list. Once a folder is found, Node reads `package.json` (the `exports` field, or `main` when there is
no `exports`) to pick the file to load. By default Node also turns paths into their **realpath**,
the real path after following every symlink. That is what makes the pnpm layout work: after entering
through a symlink, the next lookup starts from the real folder at
`.pnpm/express@4.21.2/node_modules/express`, so going up one folder immediately finds its siblings,
which are express's dependencies.

### 2. Hoisting and duplication

npm places each package as high in the tree as it can. When two packages need different versions of
the same package, only one can occupy the top-level `node_modules/<name>`. The other versions are
nested under the packages that need them. Which version wins the top spot depends on install order,
so adding one new dependency can change the version a phantom dependency "happens" to find. Nested
versions can also be duplicated many times.

### 3. A content-addressable store

pnpm stores each file by the hash of its contents in a global store (`pnpm store path`). During
install, files from the store are hardlinked into `node_modules/.pnpm/<name>@<version>/node_modules/<name>`.
A hardlink means one file's contents on disk with several names, so it takes no extra space. The
consequence is that editing a file in `node_modules` (for debugging, say) also changes the file in
the store and in every other project using it. Use `pnpm patch` for deliberate changes.

### 4. Lockfiles

A lockfile records the result of resolution: the exact version of every package, its URL or
integrity hash, and how dependencies connect. npm's `package-lock.json` records each package's
position in the folder tree (`"node_modules/express"`). `pnpm-lock.yaml` records the dependency
graph, and the folder layout is derived from that graph. Both store the same `sha512` hash for the
same tarball, so installed package contents can be verified. `--frozen-lockfile` (pnpm) or `npm ci`
refuses to install when the lockfile does not match `package.json`, and that is what CI should use.

## Experiment

Two folders with the same `package.json`, `{"dependencies": {"express": "4.21.2"}}`, installed with
npm 10.9 and pnpm 10.28 on Node 22 (`--ignore-scripts`, separate caches). `app.js` tries
`require("debug")`, which is **not** declared.

```js
try { require("debug"); console.log("require(debug): OK (phantom)"); }
catch (e) { console.log("require(debug):", e.code); }
console.log("resolve express ->", path.relative(process.cwd(), require.resolve("express")));
```

### npm: flat, and the phantom dependency works

```text
added 69 packages in 2s
require(debug): OK (phantom)
resolve express -> node_modules/express/index.js
top-level entries: 67
phantom debug version: 2.6.9
```

67 of the 69 packages sit directly in `node_modules`. `require("debug")` works and returns version
2.6.9, the version express needs, not one the application chose.

### pnpm: only direct dependencies are visible

```text
Done in 863ms using pnpm v10.28.0
require(debug): MODULE_NOT_FOUND
resolve express -> node_modules/.pnpm/express@4.21.2/node_modules/express/index.js
top-level: .modules.yaml .pnpm .pnpm-workspace-state-v1.json express
express sees: 32 entries, debug -> ../../debug@2.6.9/node_modules/debug
```

The top level only holds `express`, as a symlink. Express itself sees 32 entries (itself and its
dependencies), including `debug`, which is also a symlink. The phantom dependency fails right away,
on the developer's machine, not in production.

### Adding `debug@4.3.4` directly

```text
npm:
node_modules/debug/package.json -> 4.3.4
node_modules/body-parser/node_modules/debug/package.json -> 2.6.9
node_modules/express/node_modules/debug/package.json -> 2.6.9
node_modules/finalhandler/node_modules/debug/package.json -> 2.6.9
node_modules/send/node_modules/debug/package.json -> 2.6.9

pnpm:
node_modules/.pnpm/debug@2.6.9
node_modules/.pnpm/debug@4.3.4
```

In npm, version 4.3.4 takes the top spot, and version 2.6.9, which used to be a single copy, is now
duplicated **four times** under each package that needs it. In pnpm, each version exists exactly
once.

### The store and hardlinks

```text
express/index.js: 2 hardlinks          ← store + first project
pnpm install --offline --frozen-lockfile (second project): Done in 325ms
express/index.js: 3 hardlinks          ← store + two projects
store: 5.9M
```

The second project installs in 0.3 seconds with no network, because all contents are already in the
store. The hardlink count goes from 2 to 3: the same file on disk now has three names.

### Lockfiles record the same hash

```text
package-lock.json:  "node_modules/express": { "version": "4.21.2", "integrity": "sha512-28HqgMZA..." }
pnpm-lock.yaml:     express@4.21.2: resolution: {integrity: sha512-28HqgMZA...}
```

## Practical implications

- **Declare every package you `import`.** Code that relies on a phantom dependency can break just
  because another dependency was updated. The ESLint rule `import/no-extraneous-dependencies` helps
  catch this under npm.
- **pnpm surfaces that mistake earlier.** If a third-party tool fails because of the isolated layout,
  fix it by adding the missing dependency, or use `publicHoistPattern` sparingly, rather than
  reaching straight for `shamefully-hoist`.
- **Do not edit files in pnpm's `node_modules`** for long experiments. Hardlinks leak the change into
  the store. Use `pnpm patch`.
- **Always commit the lockfile and use `--frozen-lockfile` or `npm ci` in CI.** This repo does so in
  its CI workflow.
- **Duplicate versions in `node_modules` also mean duplicates in the bundle** when the package runs in
  the browser. Check with `pnpm why <name>` or `npm ls <name>`.

## Primary sources

- [Node.js: Modules, loading from `node_modules` folders](https://nodejs.org/api/modules.html#loading-from-node_modules-folders)
  and [`--preserve-symlinks`](https://nodejs.org/api/cli.html#--preserve-symlinks)
- [Node.js: Packages, `exports`](https://nodejs.org/api/packages.html#package-entry-points)
- [pnpm: Symlinked `node_modules` structure](https://pnpm.io/symlinked-node-modules-structure) and
  [Motivation](https://pnpm.io/motivation)
- [npm docs: `npm install` algorithm](https://docs.npmjs.com/cli/commands/npm-install#algorithm) and
  [`package-lock.json`](https://docs.npmjs.com/cli/configuring-npm/package-lock-json)
- [pnpm: `.npmrc` hoisting settings](https://pnpm.io/npmrc#dependency-hoisting-settings)
