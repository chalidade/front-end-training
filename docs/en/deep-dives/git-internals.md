# Deep Dive: Git from the Inside, Objects, Refs, the Index, and Packfiles

> Related: [05 Git & Version Control](../roadmap/05-git-vcs.md). Other deep dives:
> [Module bundler from scratch](module-bundler.md) (graphs and content hashes show up there too)

## Opening questions

Why does changing one letter in the first commit change the hash of **every** commit after it? Why
can a commit "lost" after `reset --hard` still be rescued? If Git stores a full snapshot for every
commit, why does a repo with thousands of commits stay small? And if Git never records renames, how
does `git log` know that `util.js` became `helpers.js`?

All of these come down to one idea: Git is a **key-value database whose keys are hashes of their
content**, plus a few small text files that point at particular keys.

## Mental model

There are three layers:

1. **The object database** (`.git/objects`): content that never changes. Four kinds of object:
   - **blob**: a file's content, with no file name and no permissions.
   - **tree**: one directory, holding a list of `(mode, type, hash, name)`.
   - **commit**: the hash of one tree (the root snapshot), parent hashes, author, committer, and a
     message.
   - **tag** (annotated): a named pointer to another object, with a message and an optional
     signature.
2. **Refs** (`.git/refs`, `.git/HEAD`): small text files holding a hash or the name of another
   ref. A branch is just a file with 40 hexadecimal characters. `HEAD` usually holds
   `ref: refs/heads/main`.
3. **The index** (`.git/index`): the staging area, a draft of the tree for the next commit, stored
   in a single binary file.

Each object's key is the SHA-1 of `"<type> <size>\0<content>"`. Because the key is determined by
the content, objects **can't be changed**: different content always has a different key. Commands
that "change" history, such as `rebase` and `commit --amend`, actually create new objects and move
a ref.

```text
  refs/heads/main ──► commit C3 ──parent──► commit C2 ──parent──► commit C1
                        │                     │                     │
                       tree                  tree                  tree
                      ╱    ╲                ╱    ╲                   │
                   blob    tree(src)     blob    tree(src)          blob
                     ▲                     ▲
                     └── objects with the same content are shared, not copied ──┘
```

## Detailed mechanism

### 1. Content-addressable storage

`git hash-object` computes a file's key, and you can do it without Git at all: the header
`blob <size>\0` is joined with the file content and SHA-1 hashed. Objects are stored zlib-compressed
at `.git/objects/<first 2 characters>/<remaining 38>`. That directory split only exists so a single
folder doesn't hold hundreds of thousands of files.

The consequence: two files with identical content (in any folder, in any commit) are stored
**once**. Trees that don't change between commits are reused too, so a new commit only adds
objects for the parts that actually changed, plus the trees on the path to them.

Git also supports a SHA-256 object format (`git init --object-format=sha256`). The concepts are the
same, the hashes are just 64 characters long, and SHA-1 and SHA-256 repos can't yet exchange objects
directly.

### 2. A commit is a snapshot, not a diff

A commit points to a root tree, not a list of changes. The diff you see in `git show` is
**computed on the spot** by comparing the commit's tree with its parent's tree. That's why checking
out any commit is fast: Git doesn't replay thousands of patches, it just reads one tree.

### 3. A commit hash covers the whole history

A commit contains its parent's hash, and the commit hash is computed from all of its content. So
changing the first commit changes its hash, which changes the content of the second commit (which
records the parent hash), and so on up to the tip of the branch. Git history is a **Merkle DAG**:
the hash at a branch tip verifies all the content and ordering beneath it.

This is the technical reason behind "don't rebase a branch that's been pushed and shared". Rebase
doesn't move commits, it creates new commits with new hashes. Anyone still holding the old commits
will see two unrelated histories.

### 4. Refs, HEAD, and the reflog

A branch is a file holding a hash (or one line in `.git/packed-refs` once `git gc` packs refs that
rarely change). Creating a branch means writing 41 bytes; switching branches means changing what
`HEAD` holds, then updating the working tree. **Detached HEAD** means `HEAD` holds a hash directly
instead of `ref: refs/heads/...`.

Every time a ref moves, Git records it in `.git/logs/` (the **reflog**): the old hash, the new
hash, and why. `reset --hard` only moves a ref; the old commits stay in the object database until
they're garbage collected. By default, reflog entries still reachable from the branch tip are kept
for 90 days, and unreachable ones for 30 days (`gc.reflogExpire`, `gc.reflogExpireUnreachable`).

### 5. The index is a draft of the next tree

`git add` does two things: it writes the blob to the object database (right away, not at commit
time) and records `(mode, hash, path)` in `.git/index`. `git commit` then builds a tree object from
the index, creates a commit object, and moves the ref. The index also stores file metadata (mtime,
size, inode) so `git status` doesn't have to re-hash every file: only files whose metadata changed
get their content checked.

### 6. Packfiles and delta compression

New objects are stored as **loose objects**: one file per object, compressed but whole. During
`git gc` (automatic or manual) or during `push`/`fetch`, Git packs objects into a **packfile**.
Inside a pack, similar objects are stored as **deltas** against other objects. The heuristic groups
objects by type, file name, and size, and usually stores the newer version whole and older versions
as deltas, because newer versions are read more often.

So "Git stores snapshots" is true at the model level, and "Git stores diffs" is true at the physical
storage level. They don't contradict each other: deltas in a pack are a compression detail, not
part of the data model.

### 7. Renames aren't recorded, they're detected

A tree only holds names and hashes. There's no "rename" object. When `git log`, `git diff`, or
`merge` needs one, Git compares files that disappeared with files that appeared, and treats them as
a rename if their content is similar enough (50% by default, set with `-M<n>%`). As a result, a
rename that also rewrites almost the whole file shows up as a delete plus an add.

### 8. Three-way merge

To merge two branches, the default `ort` strategy finds the **merge base** (the best common
ancestor) and compares three versions: the base, our side, and their side. Parts changed by only
one side are taken automatically. Parts changed differently by both sides become conflicts. That's
why a good merge base matters: without one, Git can't tell "you added this line" from "they deleted
this line".

## Experiments

All output below is real output from Git 2.43 on Linux. Global configuration is disabled
(`GIT_CONFIG_GLOBAL=/dev/null`), and the commit author and date are fixed so the hashes are
reproducible. If you run the same commands with the same name, email, and
`GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE`, you'll get exactly the same commit hashes. (The commands use
Indonesian file names and messages: `halo` = hello, `pertama` = first, `kedua` = second, `salinan`
= copy, `baris` = line, `besar` = large, `diubah` = changed, `fungsi` = function, `tambahan` =
addition, `kode baru` = new code. The lines `-- setelah commit` and `-- setelah mengubah …` mean
"after commit" and "after changing …".)

**1. A blob hash can be computed without Git.**

```bash
git init -q -b main demo && cd demo
find .git -type f -not -path '*/hooks/*' | sort
printf 'halo\n' > a.txt
git hash-object a.txt
printf 'blob 5\0halo\n' | sha1sum
```

```text
.git/HEAD
.git/config
.git/description
.git/info/exclude
1185b465e5d77cbaf348effaf07b801e63998d17
1185b465e5d77cbaf348effaf07b801e63998d17  -
```

An empty repo is just a few text files. The hash from `git hash-object` is exactly the SHA-1 of
`blob 5\0halo\n`.

**2. `add` writes the blob, `commit` writes the tree and commit.**

```bash
git add a.txt
find .git -type f -not -path '*/hooks/*' | sort
git ls-files --stage
git commit -q -m "pertama"
find .git/objects -type f | sort
cat .git/HEAD; cat .git/refs/heads/main
git cat-file -p HEAD; git cat-file -p 'HEAD^{tree}'
```

```text
.git/HEAD
.git/config
.git/description
.git/index
.git/info/exclude
.git/objects/11/85b465e5d77cbaf348effaf07b801e63998d17
100644 1185b465e5d77cbaf348effaf07b801e63998d17 0	a.txt
-- setelah commit
.git/objects/11/85b465e5d77cbaf348effaf07b801e63998d17
.git/objects/25/1e10c9f5a2c2a1f8d4850d1da51d7883f3c74e
.git/objects/e7/ac31d3ca82b43d2da0db6361fdcd02020b4b1d
ref: refs/heads/main
e7ac31d3ca82b43d2da0db6361fdcd02020b4b1d
-- cat-file
tree 251e10c9f5a2c2a1f8d4850d1da51d7883f3c74e
author Budi <budi@example.com> 1796778000 +0700
committer Budi <budi@example.com> 1796778000 +0700

pertama
--
100644 blob 1185b465e5d77cbaf348effaf07b801e63998d17	a.txt
```

The blob is already in the object database before the commit, and `.git/index` appears. After the
commit there are two new objects (a tree and a commit). The `main` branch is just a file holding that
commit's hash, and `HEAD` points to the branch. The commit itself is plain text: a tree line,
author, committer, and message. The first commit has no `parent` line.

**3. Identical content is stored once.**

```bash
mkdir src; printf 'x\n' > src/b.txt; printf 'halo\n' > salinan.txt
git add .; git commit -q -m "kedua"
git cat-file -p 'HEAD^{tree}'
git count-objects
```

```text
100644 blob 1185b465e5d77cbaf348effaf07b801e63998d17	a.txt
100644 blob 1185b465e5d77cbaf348effaf07b801e63998d17	salinan.txt
040000 tree add4794d9c94872b96c1697c056fb82ae0d72880	src
7 objects, 28 kilobytes
```

`a.txt` and `salinan.txt` point to **the same blob**. There are only 7 objects in total: 2 blobs
(`halo` and `x`), 3 trees (the first root, the second root, `src`), and 2 commits.

**4. Changing the first commit changes every hash after it.**

Three more commits are added, then the content of `a.txt` in the **first** commit is replaced and
the other commits are rebased on top of it.

```bash
for i in 3 4 5; do printf "baris $i\n" >> src/b.txt; git commit -qam "ke-$i"; done
git log --format='%h %s'
ROOT=$(git rev-list --max-parents=0 HEAD)
git checkout -q -b fix $ROOT; printf 'halo!\n' > a.txt; git commit -q --amend -am "pertama"
git rebase -q --onto fix $ROOT main; git branch -q -D fix
git log --format='%h %s'
```

```text
e5afbcb ke-5
b5dacc5 ke-4
70a46ab ke-3
cf5f7a2 kedua
e7ac31d pertama
-- setelah mengubah a.txt di commit pertama
2efbb16 ke-5
2db8464 ke-4
50c6f5f ke-3
2e1cd38 kedua
4f9ddc8 pertama
```

The messages, author, and dates are exactly the same, but all five hashes changed. Commit `ke-5`
itself never touches `a.txt`; its hash changed only because the chain of parents beneath it changed.

**5. `reset --hard` doesn't delete anything.**

```bash
git reset -q --hard HEAD~3
git log --format='%h %s'
git reflog --format='%h %gs' | head -4
git reset -q --hard 'HEAD@{1}'
git log --oneline -1
```

```text
2e1cd38 kedua
4f9ddc8 pertama
2e1cd38 reset: moving to HEAD~3
2efbb16 rebase (finish): returning to refs/heads/main
2efbb16 rebase (pick): ke-5
2db8464 rebase (pick): ke-4
2efbb16 ke-5
```

Three commits look "lost", but the reflog still records where `main` was before (`HEAD@{1}`). One
more `reset` brings everything back.

**6. Snapshots in the model, deltas on disk.**

One 2,000-line file (about 32 KB), committed 50 times, with each commit changing just one line.

```bash
seq 1 2000 | sed 's/^/baris nomor /' > besar.txt; git add .; git commit -q -m v1
for i in $(seq 2 50); do sed -i "${i}s/\$/ diubah/" besar.txt; git commit -qam "v$i"; done
git count-objects -v | grep -E '^(count|size):'
git gc -q
git count-objects -v | grep -E '^(count|size-pack|in-pack):'
git verify-pack -v .git/objects/pack/*.idx   # summarised with awk
```

```text
count: 150 size: 800
count: 0 in-pack: 150 size-pack: 25
blob utuh: 2  blob delta: 48
utuh   54321ea4d9ecb1655479412c82d855872c1726ea size 33236 di-pack 4782
delta  0f1ede20c3161b14a8ee277376dd1e27dbfe1ab8 size 14 di-pack 25 depth 1
delta  8440cafd809b0fe8ae6731cc121c2777ee40ba79 size 30 di-pack 41 depth 2
```

(`utuh` = whole, `di-pack` = size in the pack.) Before `gc`: 150 loose objects (50 blobs, 50 trees,
50 commits) take 800 KiB on disk. Each version of the file is stored whole (compressed), and every
small object still takes at least one filesystem block. After `gc`: one 25 KB pack. Of the 50
blobs, only 2 are stored whole, and **the whole one is the newest version** (`54321ea…` =
`HEAD:besar.txt`). Older versions are stored as deltas of a few dozen bytes.

**7. Renames are detected from content similarity.**

```bash
seq 1 40 | sed 's/^/fungsi /' > util.js; git add .; git commit -q -m awal
git mv util.js helpers.js; printf 'tambahan\n' >> helpers.js; git commit -qam "rename + ubah sedikit"
git show --stat -M --format='%s' HEAD
git mv helpers.js lib.js; seq 1 40 | sed 's/^/kode baru /' > lib.js; git commit -qam "rename + tulis ulang"
git show --stat -M --format='%s' HEAD
```

```text
rename + ubah sedikit

 util.js => helpers.js | 1 +
 1 file changed, 1 insertion(+)
rename + tulis ulang

 helpers.js | 41 -----------------------------------------
 lib.js     | 40 ++++++++++++++++++++++++++++++++++++++++
 2 files changed, 40 insertions(+), 41 deletions(-)
```

(`ubah sedikit` = small change, `tulis ulang` = rewrite.) Both were made with the same `git mv`,
but only the first shows up as a rename. `git mv` records nothing beyond "remove the old name, add
the new name". Renames are recomputed from content similarity every time.

## Practical implications

- **Put renames and large changes in separate commits.** That way `git log --follow`, `blame`, and
  merges can still follow the file.
- **Don't rebase or force-push a shared branch.** If you must, use `--force-with-lease` so you don't
  silently overwrite someone else's commits.
- **A "lost" commit can almost always be rescued** through `git reflog`, as long as it hasn't been
  garbage collected. Don't rush to run `git gc --prune=now` in a panic.
- **Large files that change often (video, datasets, build output) defeat delta compression.** Keep
  them outside Git or use Git LFS, and put build output in `.gitignore`.
- **A secret that was ever committed stays in history**, even if the file is deleted in the next
  commit. Rotate the secret first, then clean up history.
- **Know `HEAD~` from `HEAD@{}`**: `~` walks parents in the commit graph, `@{}` walks the history of
  a ref's positions (the reflog).

## Exercises

Try them before opening the answers. Every answer was tested in a fresh empty repo with
`git count-objects -v`, `git ls-tree`, and `git reflog`.

1. In an empty repo you create `a/x.txt` and `b/y.txt`, both containing `halo` (with a trailing
   newline), then run `git add .`. How many objects are in `.git/objects` before committing? How
   many after `git commit`, and which ones?
2. Without running Git, how do you compute the blob hash for the content `halo\n`?
3. After `git commit --amend -m "new message"`, what happens to the old commit? Can you still get it
   back?
4. You run `git add f.txt` while it contains `v1`, change the file to `v2`, then run `git commit`
   without adding again. Which content goes into the commit, and what does `git status` say
   afterwards?
5. A 50-line file is moved with `git mv` without changing its content. In another commit it is moved
   again and its content is fully rewritten. How does `git show -M` display the two commits?

::: details Answers
1. **One object before the commit, five after.** `git add` writes the blob immediately, and because
   the contents are identical, both files share **one** blob
   (`1185b465e5d77cbaf348effaf07b801e63998d17`). The commit adds three trees (root, `a`, `b`) and one
   commit object, for a total of 5.
2. **SHA-1 of `"blob <size>\0<content>"`.** For `halo\n` the size is 5 bytes, so the hashed bytes are
   `blob 5\0halo\n`. Tested with Python's `hashlib.sha1`: the result matches `git hash-object`
   exactly, `1185b465…`.
3. **The old commit still exists.** `--amend` creates a new commit with a new hash and moves the
   branch. `git cat-file -t <old hash>` still answers `commit`, and `git reflog` records both
   (`HEAD@{1}: commit (initial)` and `HEAD@{0}: commit (amend)`). You can get it back with
   `git reset --hard HEAD@{1}` until the reflog entry expires and `gc` cleans it up.
4. **`v1` goes into the commit.** The commit is built from the index, and the index recorded the `v1`
   blob at `git add` time. The working tree is still `v2`, so `git status --short` shows ` M f.txt`.
   Use `git commit -a` or `git add` again if you want the latest version.
5. **The first commit shows as a rename** (`big.txt => renamed.txt`, 0 lines changed). The second
   shows as **a delete plus an add** (`D renamed.txt`, `A again.txt`), because the content is no
   longer similar enough (50% by default). Git never records renames; it only infers them from
   content similarity. Keep renames and large edits in separate commits so history stays easy to
   follow.
:::

## Primary sources

- [Pro Git, chapter 10: Git Internals](https://git-scm.com/book/en/v2/Git-Internals-Plumbing-and-Porcelain)
- [Git docs: `gitformat-pack`](https://git-scm.com/docs/gitformat-pack) and
  [`gitformat-index`](https://git-scm.com/docs/gitformat-index)
- [Git docs: `git-gc`](https://git-scm.com/docs/git-gc) (the `gc.reflogExpire` setting) and
  [`git-reflog`](https://git-scm.com/docs/git-reflog)
- [Git docs: `git-diff` option `-M`](https://git-scm.com/docs/git-diff#Documentation/git-diff.txt--Mltngt)
  (rename detection)
- [Git docs: merge strategies (`ort`)](https://git-scm.com/docs/merge-strategies)
- [Git docs: hash function transition (SHA-256)](https://git-scm.com/docs/hash-function-transition)
- [Write yourself a Git](https://wyag.thb.lt/): rebuilding a simple Git in Python
