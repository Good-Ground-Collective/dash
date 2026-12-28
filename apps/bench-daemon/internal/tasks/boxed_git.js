'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Makes and saves the clone of a boxed task, in a container that holds only the
 * task's folder. Everything in that folder is the task's, so this trusts none
 * of it: it is the container, not this script, that keeps the bench safe. The
 * settings below are what keeps an honest clone's work as it is. work_saver.go
 * holds the same rules for what counts as work on this machine: change both. They
 * differ on what counts as pushed, since here nothing outlives the container, and
 * on a git am that has stopped, which only this one refuses to save.
 *
 * The arguments are the folder and a JSON request. Paths and ref names are held
 * as one character for each byte, so that any name git has survives.
 */
const [folder, encodedRequest] = process.argv.slice(1);
const request = JSON.parse(encodedRequest);
const workspace = fs.realpathSync(folder);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-git-'));

const zeroID = '0'.repeat(40);
const gitlinkMode = '160000';
const forcingStates = [
  'bisect',
  'cherry-pick',
  'conflict',
  'intent-to-add',
  'lfs-objects',
  'merge',
  'nested-repository',
  'outside-worktree',
  'rebase',
  'revert',
  'started-repository',
  'symbolic-ref',
];
const savedRef = 'refs/dash/saved';
const madeMarker = 'dash-boxed';
const leftRefs = 'refs/dash/left/';
const keptRefs = 'refs/dash/kept/';
const fetchedFiles = ['ORIG_HEAD', 'FETCH_HEAD'];
const commitIDs = /\b[0-9a-f]{40,64}\b/g;
const objectID = /^[0-9a-f]{40,64}$/;
const leftOutByGit = /could not open directory|ignoring (broken|ref with)/;

/** Whether the disk that holds the clone at dir takes names that differ only in case for one. */
function tellsNoCaseApart(dir) {
  return fs.existsSync(path.join(dir, '.GIT'));
}

const fixedSettings = [
  ['safe.directory', '*'],
  ['core.hooksPath', '/dev/null'],
  ['core.fsmonitor', 'false'],
  ['core.untrackedCache', 'false'],
  ['core.splitIndex', 'false'],
  ['core.sparseCheckout', 'false'],
  ['core.safecrlf', 'false'],
  ['core.ignoreStat', 'false'],
  ['log.showSignature', 'false'],
  ['commit.gpgSign', 'false'],
  ['tag.gpgSign', 'false'],
  ['gc.auto', '0'],
  ['pack.useBitmaps', 'false'],
  ['maintenance.auto', 'false'],
  ['init.defaultRefFormat', 'files'],
  ...(request.op === 'make'
    ? [['core.logAllRefUpdates', 'false']]
    : [['core.ignoreCase', String(tellsNoCaseApart(workspace))]]),
];

/** A string of one character for each byte, as the arguments of a program. */
const native = (bytes) => Buffer.from(bytes, 'latin1').toString('utf8');

/** The path of the file at relative, below dir. */
const below = (dir, relative) =>
  Buffer.concat([Buffer.from(dir + '/'), Buffer.from(relative, 'latin1')]);

const lstat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

/**
 * Lets this account list and change every folder from the workspace down, and
 * read every file in a .git folder, following no link, so that what a task
 * closed is saved and not left out. The files of the work keep their modes.
 * What cannot be opened up is left for the save itself to report.
 */
function openFolders() {
  const caseless = tellsNoCaseApart(workspace);
  const isGitFolder = (name) => {
    const spelled = name.toString('latin1');
    return (caseless ? spelled.toLowerCase() : spelled) === '.git';
  };
  const waiting = [{ dir: Buffer.from(workspace), inGit: false }];
  while (waiting.length > 0) {
    const { dir, inGit } = waiting.pop();
    attempt(() => fs.chmodSync(dir, 0o700));
    attempt(() => {
      for (const entry of fs.readdirSync(dir, {
        encoding: 'buffer',
        withFileTypes: true,
      })) {
        const at = Buffer.concat([dir, Buffer.from('/'), entry.name]);
        if (entry.isDirectory())
          waiting.push({ dir: at, inGit: inGit || isGitFolder(entry.name) });
        else if (inGit && entry.isFile()) attempt(() => letOwnerRead(at));
      }
    });
  }
}

/** Does what can be done, and leaves the rest. */
function attempt(change) {
  try {
    change();
  } catch {
    return;
  }
}

function letOwnerRead(file) {
  const { mode } = fs.lstatSync(file);
  if (!(mode & 0o400)) fs.chmodSync(file, (mode & 0o7777) | 0o400);
}

/**
 * Fails, naming it, when a reflog of the repository or of a linked worktree of
 * it cannot be read. git takes such a reflog for an empty one, and the save
 * would leave out what only it names.
 */
function requireReadableReflogs(repo) {
  const folder = (option) =>
    Buffer.from(
      line(repo, ['rev-parse', '--path-format=absolute', option]),
      'latin1',
    );
  const inside = (dir, name) =>
    Buffer.concat([dir, Buffer.from('/'), Buffer.from(name)]);

  const common = folder('--git-common-dir');
  const linked = inside(common, 'worktrees');
  const gitDirs = [folder('--git-dir'), common];
  if (lstat(linked))
    for (const name of fs.readdirSync(linked, { encoding: 'buffer' }))
      gitDirs.push(inside(linked, name));

  const waiting = gitDirs.map((gitDir) => inside(gitDir, 'logs'));
  const seen = new Set();
  while (waiting.length > 0) {
    const at = waiting.pop();
    try {
      const info = fs.statSync(at, { throwIfNoEntry: false });
      if (!info || seen.has(`${info.dev}:${info.ino}`)) continue;
      seen.add(`${info.dev}:${info.ino}`);
      if (info.isFile()) fs.closeSync(fs.openSync(at, 'r'));
      if (!info.isDirectory()) continue;
      for (const name of fs.readdirSync(at, { encoding: 'buffer' }))
        waiting.push(inside(at, name));
    } catch (error) {
      throw new Error(
        `the reflog ${path.relative(workspace, at.toString())} cannot be read: ${error.code}`,
      );
    }
  }
}

function environment(settings, extra) {
  const env = {
    PATH: process.env.PATH,
    HOME: scratch,
    XDG_CONFIG_HOME: scratch,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_GRAFT_FILE: '/dev/null',
    GIT_NO_LAZY_FETCH: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Dash bench',
    GIT_AUTHOR_EMAIL: 'bench@dash.invalid',
    GIT_COMMITTER_NAME: 'Dash bench',
    GIT_COMMITTER_EMAIL: 'bench@dash.invalid',
    GIT_CONFIG_COUNT: String(settings.length),
    ...extra,
  };
  settings.forEach(([key, value], i) => {
    env['GIT_CONFIG_KEY_' + i] = key;
    env['GIT_CONFIG_VALUE_' + i] = value;
  });
  return env;
}

/**
 * Runs git and answers its exit status and what it printed, failing on a status
 * that accept does not hold, and when git says it left out a ref or a folder it
 * could not read. git runs in the repository's work tree: rewriting an
 * index there, it looks at the files written in the same moment as the index,
 * and would else record an edit among them as no change.
 */
function invoke(repo, args, { input, accept = [0], stdout = 'pipe' } = {}) {
  const ran = spawnSync('git', args, {
    env: repo.env,
    cwd: repo.workTree ?? scratch,
    input: input === undefined ? undefined : Buffer.from(input, 'latin1'),
    stdio: ['pipe', stdout, 'pipe'],
    maxBuffer: 1 << 28,
  });
  if (ran.error) throw ran.error;
  const said = ran.stderr.toString('utf8');
  if (!accept.includes(ran.status) || leftOutByGit.test(said)) {
    throw new Error(`git ${args[0]} failed: ${said.slice(-300)}`);
  }
  return {
    status: ran.status,
    output: ran.stdout ? ran.stdout.toString('latin1') : '',
  };
}

const output = (repo, args, options) => invoke(repo, args, options).output;
const line = (repo, args, options) =>
  output(repo, args, options).replace(/\n$/, '');
const list = (repo, args, options) =>
  output(repo, args, options).split('\0').filter(Boolean);
const lines = (text) => text.split('\n').filter(Boolean);

/**
 * The repository at gitDir, with the filters and hooks it configures turned off.
 * One to be saved must have reflogs that can be read.
 */
function openRepository(gitDir, workTree) {
  const located = { GIT_DIR: gitDir, GIT_WORK_TREE: workTree };
  const plain = { env: environment(fixedSettings, located) };
  const settings = [...fixedSettings];
  for (const [section, blanks] of [
    [
      'filter',
      [
        ['clean', ''],
        ['smudge', ''],
        ['process', ''],
        ['required', 'false'],
      ],
    ],
    ['hook', [['enabled', 'false']]],
  ]) {
    const keys = list(
      plain,
      ['config', '-z', '--name-only', '--get-regexp', `^${section}\\.`],
      { accept: [0, 1] },
    );
    const named = new Set(
      keys
        .filter((key) => key.lastIndexOf('.') > section.length)
        .map((key) => key.slice(0, key.lastIndexOf('.') + 1)),
    );
    for (const prefix of named) {
      for (const [name, value] of blanks)
        settings.push([native(prefix) + name, value]);
    }
  }
  const opened = { env: environment(settings, located), gitDir, workTree };
  if (request.op === 'save') requireReadableReflogs(opened);
  return opened;
}

const withIndex = (repo, index) => ({
  ...repo,
  env: { ...repo.env, GIT_INDEX_FILE: index },
});

const verified = (repo, revision) =>
  line(repo, ['rev-parse', '-q', '--verify', revision], { accept: [0, 1] });

/** What HEAD is: the commit, or none for a branch with no commit, and the branch, or none when detached. */
function readHead(repo) {
  const commit = verified(repo, 'HEAD^{commit}') || null;
  const branch =
    line(repo, ['symbolic-ref', '-q', 'HEAD'], { accept: [0, 1] }) || null;
  if (
    !commit &&
    (!branch ||
      lines(output(repo, ['for-each-ref', '--format=%(refname)'])).includes(
        branch,
      ))
  ) {
    throw new Error('HEAD names no commit');
  }
  return { commit, branch };
}

const emptyTree = (repo) => line(repo, ['mktree'], { input: '' });

/** The mode, type and id of every file in tree, by its path. */
const entriesOf = (repo, tree) =>
  new Map(
    list(repo, ['ls-tree', '-r', '-z', '--full-tree', tree]).map((entry) => {
      const tab = entry.indexOf('\t');
      return [entry.slice(tab + 1), entry.slice(0, tab)];
    }),
  );

/** The submodules that tree, or a commit, records: the commit each is at, by its path. */
function submodulesOf(repo, tree) {
  const found = new Map();
  if (!tree) return found;
  for (const [file, entry] of entriesOf(repo, tree)) {
    const [mode, , id] = entry.split(' ');
    if (mode === gitlinkMode) found.set(file, id);
  }
  return found;
}

/** The entries of the index with the stage of each, 0 when it is in no conflict. */
const stagedEntries = (repo) =>
  list(repo, ['ls-files', '-s', '-z']).map((entry) => {
    const tab = entry.indexOf('\t');
    const [mode, id, stage] = entry.slice(0, tab).split(' ');
    return { mode, id, stage, file: entry.slice(tab + 1) };
  });

/**
 * A commit for each side of the conflicts among entries, with that side's
 * version of every conflicted file, so that no staged version is lost.
 */
function conflictSides(repo, entries) {
  const sides = [];
  for (const side of ['1', '2', '3']) {
    const held = entries.filter(({ stage }) => stage === side);
    if (held.length === 0) continue;
    const index = path.join(
      fs.mkdtempSync(path.join(scratch, 'index-')),
      'index',
    );
    const versions = withIndex(repo, index);
    invoke(versions, ['update-index', '-z', '--index-info'], {
      input: held
        .map(({ mode, id, file }) => `${mode} ${id}\t${file}\0`)
        .join(''),
    });
    sides.push(
      commit(
        repo,
        line(versions, ['write-tree']),
        [],
        `Staged in a conflict, stage ${side}\n`,
      ),
    );
  }
  return sides;
}

/**
 * Reads the worktree at dir into the tree of its files and the tree of its
 * index, through a copy of the index. own are the linked worktrees of the
 * task's clone, which are read by themselves. The copy is dated at the start of
 * time, so that git compares the content of every file and takes none for
 * unchanged by its size and times alone. sides are the staged versions of files
 * in conflict.
 */
function snapshot(repo, dir, own) {
  const head = readHead(repo);
  const headTree = head.commit
    ? verified(repo, head.commit + '^{tree}')
    : emptyTree(repo);

  const copies = fs.mkdtempSync(path.join(scratch, 'index-'));
  const index = path.join(copies, 'index');
  const source = path.join(
    line(repo, ['rev-parse', '--absolute-git-dir']),
    'index',
  );
  const found = fs.statSync(source, { throwIfNoEntry: false });
  const copy = withIndex(repo, index);
  if (found) {
    if (!found.isFile()) throw new Error('the index is no regular file');
    fs.copyFileSync(source, index);
    dateAtStart(index);
  } else {
    invoke(copy, ['read-tree', head.commit ?? '--empty']);
  }

  const states = new Set();
  if (losesIntent(copy)) states.add('intent-to-add');

  const entries = stagedEntries(copy);
  const conflicted = new Set(
    entries.filter(({ stage }) => stage !== '0').map(({ file }) => file),
  );
  const gitlinks = new Set(
    entries.filter(({ mode }) => mode === gitlinkMode).map(({ file }) => file),
  );
  const sides = conflictSides(repo, entries);
  const stagedIndex = path.join(copies, 'staged-index');
  let stagedTree;
  if (conflicted.size > 0) fs.copyFileSync(index, stagedIndex);
  else stagedTree = line(copy, ['write-tree']);
  if (conflicted.size > 0) states.add('conflict');

  showHiddenEdits(copy, dir);
  dateAtStart(index);
  addAll(copy, {
    dir,
    own,
    states,
    gitlinks,
    conflicted,
    recorded: submodulesOf(repo, head.commit),
  });
  if (losesLineEndings(copy)) states.add('line-endings');
  const tree = line(copy, ['write-tree']);
  if (conflicted.size > 0)
    stagedTree = settledTree(withIndex(repo, stagedIndex), entries, headTree);

  const dirty =
    conflicted.size > 0 || tree !== headTree || stagedTree !== headTree;
  return { head, headTree, stagedTree, tree, sides, dirty, states };
}

/**
 * Whether a file only marked to be added comes back untracked. One that is
 * ignored is marked again on a resume.
 */
function losesIntent(repo) {
  const intended = list(repo, [
    'diff-files',
    '--name-only',
    '-z',
    '--diff-filter=A',
  ]);
  if (intended.length === 0) return false;
  const ignored = list(repo, ['check-ignore', '--no-index', '-z', '--stdin'], {
    input: intended.join('\0') + '\0',
    accept: [0, 1],
  });
  return ignored.length < intended.length;
}

/**
 * Whether some file in the worktree has CRLF line endings that are not in what
 * was added of it, and that a checkout of it does not write again.
 */
function losesLineEndings(repo) {
  return list(repo, ['ls-files', '--eol', '-z']).some((entry) => {
    const [, added, held, attributes] =
      entry.match(/^i\/(\S*)\s+w\/(\S*)\s+attr\/([^\t]*)\t/) ?? [];
    return (
      (held === 'crlf' || held === 'mixed') &&
      added !== held &&
      !(held === 'crlf' && attributes.includes('eol=crlf'))
    );
  });
}

/** The operations under way that the git folder gitDir records. */
function operationsIn(gitDir) {
  const has = (name) => !!lstat(path.join(gitDir, name));
  const todo = path.join(gitDir, 'sequencer', 'todo');
  const sequenced = lstat(todo)?.isFile()
    ? fs.readFileSync(todo, 'latin1')
    : null;
  return Object.entries({
    bisect: has('BISECT_LOG') || has('BISECT_START'),
    'cherry-pick':
      has('CHERRY_PICK_HEAD') ||
      (sequenced !== null && !sequenced.startsWith('revert')),
    merge: has('MERGE_HEAD') || has('MERGE_AUTOSTASH'),
    rebase: has('rebase-merge') || has('rebase-apply'),
    revert: has('REVERT_HEAD') || !!sequenced?.startsWith('revert'),
  })
    .filter(([, isUnderWay]) => isUnderWay)
    .map(([state]) => state);
}

/** Dates an index so that git compares the content of every file it holds. */
const dateAtStart = (index) => fs.utimesSync(index, 1, 1);

/**
 * Clears the marks that have git not look at a file: of every file assumed
 * unchanged, and of each file left out of the worktree that is there after all.
 */
function showHiddenEdits(repo, dir) {
  const entries = list(repo, ['ls-files', '-v', '-z']).map((entry) => [
    entry[0],
    entry.slice(2),
  ]);
  const assumed = entries.filter(([tag]) => tag !== tag.toUpperCase());
  const leftOut = entries.filter(
    ([tag, file]) => tag.toUpperCase() === 'S' && lstat(below(dir, file)),
  );
  for (const [mark, marked] of [
    ['--no-assume-unchanged', assumed],
    ['--no-skip-worktree', leftOut],
  ]) {
    if (marked.length === 0) continue;
    invoke(repo, ['update-index', mark, '-z', '--stdin'], {
      input: marked.map(([, file]) => file + '\0').join(''),
    });
  }
}

/** The folders that file is in, the outermost first. */
const foldersOf = (file) =>
  file
    .split('/')
    .slice(0, -1)
    .map((_, i, parts) => parts.slice(0, i + 1).join('/'));

/**
 * The tree of repo's index with each conflicted path of entries as headTree has
 * it, so that a commit after a resume takes no conflict markers. A path is left
 * out where a file staged in no conflict needs its place.
 */
function settledTree(repo, entries, headTree) {
  const settled = entries.filter(({ stage }) => stage === '0');
  const files = new Set(settled.map(({ file }) => file));
  const folders = new Set(settled.flatMap(({ file }) => foldersOf(file)));
  const atHead = entriesOf(repo, headTree);

  const records = [];
  for (const { stage, file } of entries) {
    if (stage === '0') continue;
    records.push(`0 ${zeroID}\t${file}`);
    const isTaken =
      folders.has(file) || foldersOf(file).some((folder) => files.has(folder));
    if (atHead.has(file) && !isTaken)
      records.push(`${atHead.get(file)}\t${file}`);
  }
  invoke(repo, ['update-index', '-z', '--index-info'], {
    input: records.join('\0') + '\0',
  });
  return line(repo, ['write-tree']);
}

/**
 * The tree a resume stages for the worktree held: what was staged, and each
 * submodule at the commit that was checked out, as nothing else says so once its
 * folder is empty. One checked out at HEAD's commit stays as staged. displaces
 * says that this leaves out something that was staged.
 */
function stagedOnResume(repo, { headTree, stagedTree, tree }) {
  const atHead = submodulesOf(repo, headTree);
  const staged = submodulesOf(repo, stagedTree);
  const moved = [...submodulesOf(repo, tree)].filter(
    ([file, id]) => id !== atHead.get(file) && id !== staged.get(file),
  );
  if (moved.length === 0) return { tree: stagedTree, displaces: false };

  const copies = fs.mkdtempSync(path.join(scratch, 'index-'));
  const copy = withIndex(repo, path.join(copies, 'index'));
  invoke(copy, ['read-tree', stagedTree]);
  invoke(copy, ['update-index', '-z', '--index-info'], {
    input: moved
      .map(([file, id]) => `${gitlinkMode} ${id}\t${file}\0`)
      .join(''),
  });
  const resumed = line(copy, ['write-tree']);

  const committed = entriesOf(repo, headTree);
  const kept = entriesOf(repo, resumed);
  const displaces = [...entriesOf(repo, stagedTree)].some(
    ([file, entry]) =>
      entry !== committed.get(file) && entry !== kept.get(file),
  );
  return { tree: resumed, displaces };
}

/** The paths of the submodules that the .gitmodules file in dir names, none when git cannot read it. */
function namedSubmodules(repo, dir) {
  const file = path.join(dir, '.gitmodules');
  if (!lstat(file)?.isFile()) return new Set();
  const { output: named } = invoke(
    repo,
    ['config', '-z', '-f', file, '--get-regexp', '^submodule\\..*\\.path$'],
    { accept: [0, 1, 128] },
  );
  return new Set(
    named
      .split('\0')
      .filter(Boolean)
      .map((entry) => entry.slice(entry.indexOf('\n') + 1)),
  );
}

/** Whether relative is a folder below dir that is reached through folders only. */
function isRealFolder(dir, relative) {
  let reached = '';
  for (const part of relative.split('/')) {
    reached = reached ? reached + '/' + part : part;
    if (!lstat(below(dir, reached))?.isDirectory()) return false;
  }
  return true;
}

const ownKey = (dir, relative) => below(dir, relative).toString('latin1');

/**
 * Adds everything in the worktree that is not ignored to the index. git is kept
 * out of the repositories inside it, whose work cannot go in this one: each is
 * checked to hold nothing of its own, and told of in states unless it is a
 * submodule as recorded. One git does not track is added only when .gitmodules
 * names it, and one in conflict that is not checked out is as HEAD has it.
 */
function addAll(repo, worktree) {
  const { dir, own, gitlinks, conflicted, recorded, states } = worktree;
  const untracked = list(repo, ['ls-files', '-o', '--exclude-standard', '-z']);
  const tracked = [...new Set(list(repo, ['ls-files', '-z']))];
  const nested = untracked
    .filter((file) => file.endsWith('/'))
    .map((file) => file.slice(0, -1));
  const replaced = tracked.filter(
    (file) =>
      !gitlinks.has(file) &&
      isRealFolder(dir, file) &&
      lstat(below(dir, file + '/.git')),
  );

  const parents = new Set();
  for (const file of [...tracked, ...untracked]) {
    for (
      let at = file.replace(/\/$/, '').lastIndexOf('/');
      at > 0;
      at = file.lastIndexOf('/', at - 1)
    ) {
      const parent = file.slice(0, at);
      if (parents.has(parent)) break;
      parents.add(parent);
    }
  }
  for (const parent of parents) {
    const isOtherwiseChecked =
      own.has(ownKey(dir, parent)) ||
      gitlinks.has(parent) ||
      nested.includes(parent) ||
      replaced.includes(parent);
    if (
      !isOtherwiseChecked &&
      isRealFolder(dir, parent) &&
      lstat(below(dir, parent + '/.git'))
    ) {
      checkStarted(path.join(dir, native(parent)), states);
    }
  }

  const excluded = [];
  const records = [];
  for (const file of gitlinks) {
    if (!lstat(below(dir, file))?.isDirectory()) continue;
    if (!lstat(below(dir, file + '/.git'))) {
      if (fs.readdirSync(below(dir, file)).length > 0)
        throw new Error(
          `the submodule ${file} holds files but is no repository`,
        );
      if (conflicted.has(file)) {
        records.push(`0 ${zeroID}\t${file}`);
        if (recorded.has(file))
          records.push(`${gitlinkMode} ${recorded.get(file)}\t${file}`);
      }
      continue;
    }
    const head = checkInner(worktree, file);
    if (head) records.push(`${gitlinkMode} ${head}\t${file}`);
    excluded.push(file);
  }
  for (const file of replaced) {
    const head = own.has(ownKey(dir, file)) ? null : checkInner(worktree, file);
    records.push(`0 ${zeroID}\t${file}`);
    if (head) records.push(`${gitlinkMode} ${head}\t${file}`);
    excluded.push(file);
  }
  const named = nested.length > 0 ? namedSubmodules(repo, dir) : new Set();
  for (const file of nested) {
    const head = own.has(ownKey(dir, file)) ? null : checkInner(worktree, file);
    if (head && named.has(file))
      records.push(`${gitlinkMode} ${head}\t${file}`);
    excluded.push(file);
  }
  if (records.length > 0)
    invoke(repo, ['update-index', '-z', '--index-info'], {
      input: records.join('\0') + '\0',
    });

  const pathspecs = [
    '.',
    ...excluded.map((file) => ':(exclude,literal,top)' + file),
  ];
  invoke(repo, ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], {
    input: pathspecs.join('\0') + '\0',
  });
}

/**
 * The head of a repository inside the folder, a submodule or a clone the task
 * made, when nothing says that removing it loses work: nothing uncommitted, and
 * no commit that no network remote has by its remote-tracking refs. Those refs
 * are the task's to write, so states tells of the repository unless it is a
 * submodule at the commit recorded for it, from which nothing was pushed.
 */
function checkInner({ dir, own, recorded, states }, relative) {
  const full = path.join(dir, native(relative));
  const repo = openRepository(path.join(full, '.git'), full);
  const held = snapshot(repo, full, own);
  if (held.dirty)
    throw new Error(`the repository ${native(relative)} has uncommitted work`);

  requirePushed(repo, native(relative), states);
  const head = held.head.commit;
  if (!head || recorded.get(relative) !== head || hasPushed(repo))
    states.add('nested-repository');
  checkModules(
    path.join(gitFolderOf(repo), 'modules'),
    submodulesOf(repo, head),
    states,
  );
  return head;
}

/** Checks a repository started where files were already tracked, whose files are saved with the rest. */
function checkStarted(full, states) {
  const repo = openRepository(path.join(full, '.git'), full);
  requirePushed(repo, path.relative(workspace, full), states);
  states.add('started-repository');
  checkModules(path.join(gitFolderOf(repo), 'modules'), new Map(), states);
}

const gitFolderOf = (repo) => line(repo, ['rev-parse', '--absolute-git-dir']);

/** Whether a push from the repository moved one of its remote-tracking refs. */
const hasPushed = (repo) =>
  lines(output(repo, ['log', '-g', '--remotes', '--format=%gs'])).includes(
    'update by push',
  );

/**
 * Whether git reaches url over the network, and so not in a folder or on the
 * machine the task ran on, which are gone with its container.
 */
function isNetworkAddress(url) {
  const [, withScheme] = url.match(/^(?:https?|ssh|git):\/\/([^/?#]+)/) ?? [];
  const [, bracketed, plain] =
    url.match(/^(?:[^/:[]*@)?(?:\[([^\]/]+)\]|([^/:[\]]+)):(?!:)/) ?? [];
  const named = url.includes('://')
    ? withScheme
    : (bracketed?.replace(/^.*@/, '') ?? plain);
  if (!named) return false;

  const isBareIPv6 = !url.includes('://') && named.split(':').length > 2;
  const address = 'http://' + (isBareIPv6 ? `[${named}]` : named);
  if (!URL.canParse(address)) return false;
  const host = new URL(address).hostname.replace(/\.$/, '');
  return !(
    /^(?:.+\.)?localhost(?:\.localdomain)?$/.test(host) ||
    /^(?:127|0)\.[\d.]+$/.test(host) ||
    /^\[::(?:1|ffff:(?:7f[0-9a-f]{2}|0):[0-9a-f]+)?\]$/.test(host)
  );
}

/** Whether remote only fetches from and pushes to addresses on the network. */
const isNetworkRemote = (repo, remote) =>
  [[], ['--push']].every((direction) => {
    const asked = invoke(
      repo,
      ['remote', 'get-url', '--all', ...direction, native(remote)],
      { accept: [0, 2, 128] },
    );
    const urls = lines(asked.output);
    return (
      asked.status === 0 && urls.length > 0 && urls.every(isNetworkAddress)
    );
  });

/** The refs under refs/remotes, without those that only name another. */
const trackingRefs = (repo) =>
  lines(
    output(repo, [
      'for-each-ref',
      '--format=%(objecttype) %(objectname) %(refname) %(symref)',
      'refs/remotes',
    ]),
  )
    .map((entry) => entry.split(' '))
    .filter(([, , , symref]) => !symref)
    .map(([type, id, name]) => ({ type, id, name }));

/**
 * The commits of the remote-tracking refs that only network remotes write, by
 * the refspecs the repository has now.
 */
function networkCommits(repo) {
  const written = { true: [], false: [] };
  const special = new Set();
  for (const entry of list(
    repo,
    ['config', '-z', '--get-regexp', '^remote\\..*\\.(fetch|vcs)$'],
    { accept: [0, 1] },
  )) {
    const [key, value = ''] = entry.split('\n');
    const remote = key.slice('remote.'.length, key.lastIndexOf('.'));
    if (key.endsWith('.vcs')) special.add(remote);
    else if (value.includes(':'))
      written[isNetworkRemote(repo, remote)].push({
        remote,
        target: value.slice(value.indexOf(':') + 1),
      });
  }

  const writes = (name) => (refspec) => {
    const [start, end] = refspec.target.split('*');
    return end === undefined
      ? name === start
      : name.startsWith(start) && name.endsWith(end);
  };
  const local = [
    ...written.false,
    ...written.true.filter(({ remote }) => special.has(remote)),
  ];
  return trackingRefs(repo)
    .filter(
      ({ type, name }) =>
        type === 'commit' &&
        written.true.some(writes(name)) &&
        !local.some(writes(name)),
    )
    .map(({ id }) => id);
}

/** Fails when the repository called name, or a linked worktree of it, has a commit or a staged file that no network remote is known to have. */
function requirePushed(repo, name, states) {
  const common = line(repo, [
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  const linked = linkedGitFolders(common);
  const own = [
    ...[gitFolderOf(repo), common, ...linked].flatMap((gitDir) =>
      pendingCommits(repo, gitDir, request.pendingFiles),
    ),
    ...linked.flatMap((gitDir) => adminCommits(repo, gitDir, false, states)),
  ];
  if (listedWorktrees(repo).some(({ path: at }) => placeOf(at) === 'elsewhere'))
    states.add('outside-worktree');

  const unpushed = line(
    repo,
    ['rev-list', '-n1', '--all', '--reflog', '--stdin'],
    {
      input: [...own, ...networkCommits(repo).map((id) => '^' + id)]
        .map((id) => id + '\n')
        .join(''),
    },
  );
  if (unpushed)
    throw new Error(
      `the repository ${name} has commits that are not pushed to a network address`,
    );
}

/**
 * Checks every submodule repository kept under dir, at any depth. recorded are
 * the submodules of the commit checked out where they belong.
 */
function checkModules(dir, recorded, states) {
  const hasHead = !!lstat(path.join(dir, 'HEAD'));
  if (hasHead !== !!lstat(path.join(dir, 'objects')))
    throw new Error(`the submodule repository ${dir} is damaged`);
  if (hasHead) {
    const repo = openRepository(dir, dir);
    requirePushed(repo, path.relative(workspace, dir), states);
    const head = verified(repo, 'HEAD^{commit}');
    if (![...recorded.values()].includes(head) || hasPushed(repo))
      states.add('nested-repository');
    checkModules(path.join(dir, 'modules'), submodulesOf(repo, head), states);
    return;
  }
  if (!lstat(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory())
      checkModules(path.join(dir, entry.name), recorded, states);
  }
}

/**
 * The commits named in those files called names that the git folder gitDir has.
 * Fails when a git am is stopped there, as its patches are in no commit. A
 * rebase that applies patches has its commits, and does not count as one.
 */
function pendingCommits(repo, gitDir, names) {
  const patches = path.join(gitDir, 'rebase-apply');
  if (lstat(path.join(patches, 'applying')))
    throw new Error(
      `a git am is stopped, and its patches are only in ${path.relative(workspace, patches)}`,
    );
  const found = [];
  for (const name of names) {
    const file = path.join(gitDir, name);
    const info = fs.statSync(file, { throwIfNoEntry: false });
    if (!info) continue;
    if (!info.isFile()) throw new Error(`${name} is no regular file`);
    found.push(...(fs.readFileSync(file, 'latin1').match(commitIDs) ?? []));
  }
  return commitsAmong(
    repo,
    found.map((id) => id + '^{commit}'),
  );
}

/** The worktrees git lists, the main one first. */
function listedWorktrees(repo) {
  const found = [];
  for (const field of output(repo, [
    'worktree',
    'list',
    '--porcelain',
    '-z',
  ]).split('\0')) {
    const [name, ...rest] = field.split(' ');
    if (name === 'worktree') found.push({ path: rest.join(' ') });
    if (name === 'HEAD') found.at(-1).head = rest[0];
  }
  return found;
}

/**
 * Where the linked worktree at a path git listed is: "here", in the task's
 * folder, "gone" from it, or "elsewhere", where this cannot look.
 */
function placeOf(at) {
  const root = Buffer.from(workspace).toString('latin1') + '/';
  if (!at.startsWith(root)) return 'elsewhere';
  let reached = '';
  for (const part of at.slice(root.length).split('/')) {
    reached = reached ? reached + '/' + part : part;
    const entry = lstat(below(workspace, reached));
    if (entry?.isSymbolicLink()) return 'elsewhere';
    if (!entry?.isDirectory()) return 'gone';
  }
  return 'here';
}

/** The git folders of the linked worktrees of the repository at gitDir. */
function linkedGitFolders(gitDir) {
  const kept = path.join(gitDir, 'worktrees');
  return lstat(kept)
    ? fs.readdirSync(kept).map((name) => path.join(kept, name))
    : [];
}

function commit(repo, tree, parents, message) {
  const who = `Dash bench <bench@dash.invalid> ${Math.floor(Date.now() / 1000)} +0000`;
  const headers = [
    `tree ${tree}`,
    ...parents.map((id) => `parent ${id}`),
    `author ${who}`,
    `committer ${who}`,
  ];
  return line(repo, ['hash-object', '-t', 'commit', '-w', '--stdin'], {
    input: headers.join('\n') + '\n\n' + message,
  });
}

/** The commits that those of names the repository has are at. */
function commitsAmong(repo, names) {
  return lines(
    output(repo, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], {
      input: names.map((name) => name + '\n').join(''),
    }),
  )
    .filter((entry) => entry.endsWith(' commit'))
    .map((entry) => entry.split(' ')[0]);
}

/** Those of tips that none of pushed reaches. */
function unpushedAmong(repo, tips, pushed) {
  const unpushed = new Set(
    lines(
      output(repo, ['rev-list', '--stdin'], {
        input: [...tips, ...pushed.map((id) => '^' + id)]
          .map((id) => id + '\n')
          .join(''),
      }),
    ),
  );
  return tips.filter((id) => unpushed.has(id));
}

/** Whether any of tips has history that none of pushed has. */
const isUnpushed = (repo, tips, pushed) =>
  !!line(repo, ['rev-list', '-n1', '--stdin'], {
    input: [...tips, ...pushed.map((id) => '^' + id)]
      .map((id) => id + '\n')
      .join(''),
  });

/** A commit that holds the blob or tree id, so that it travels with the others. */
function holderOf(repo, type, id) {
  const mode = type === 'tree' ? '040000' : '100644';
  const tree = line(repo, ['mktree'], {
    input: `${mode} ${type} ${id}\tobject\n`,
  });
  return commit(repo, tree, [], 'What a ref names\n');
}

/**
 * Every ref of the clone's own, sorted into what a resume makes again and what
 * it only keeps. holdsWork says some ref names what no commit's history shows to
 * be safe: an annotated tag, which origin's tags are not fetched into the clone
 * to be, or a blob or tree that nothing pushed has. A remote-tracking ref counts
 * only when it is on no commit, and is kept under a name of the bench's own. A
 * holder has the text of the annotated tags, for the owner to read.
 */
function localRefs(repo, pushed) {
  const found = {
    refs: [],
    tags: [],
    left: [],
    tips: [],
    holders: [],
    notes: [],
    holdsWork: false,
    hasSymbolic: false,
  };
  let onGitHub;
  const isOnGitHub = (id) => {
    onGitHub ??= new Set(
      pushed.length > 0
        ? lines(
            output(
              repo,
              ['rev-list', '--objects', '--no-object-names', '--stdin'],
              {
                input: pushed.join('\n'),
              },
            ),
          )
        : [],
    );
    return onGitHub.has(id);
  };

  const listed = output(repo, [
    'for-each-ref',
    '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(symref)',
  ]);
  const named = new Set();
  for (const entry of lines(listed)) {
    const [listedName, id, type, symref] = entry.split('\0');
    const isTracking = listedName.startsWith('refs/remotes/');
    if (listedName === 'refs/stash' || (isTracking && type === 'commit'))
      continue;
    const name = isTracking ? keptRefs + id : listedName;
    if (named.has(name)) continue;
    named.add(name);
    found.hasSymbolic ||= symref !== '';

    let [object, kind] = [id, type];
    while (kind === 'tag') {
      const raw = output(repo, ['cat-file', 'tag', object]);
      found.tags.unshift(Buffer.from(raw, 'latin1').toString('base64'));
      found.notes.push(raw);
      found.holdsWork = true;
      [, object, kind] = raw.match(/^object ([0-9a-f]+)\ntype (\w+)\n/);
    }
    if (kind === 'commit') {
      found.tips.push(object);
    } else {
      found.holders.push(holderOf(repo, kind, object));
      found.holdsWork ||= !isOnGitHub(object);
    }
    if (name.startsWith(leftRefs) || name === savedRef) found.left.push(object);
    else found.refs.push([name, id]);
  }
  if (found.notes.length > 0) {
    const blob = line(repo, ['hash-object', '-w', '--stdin'], {
      input: found.notes.join('\n'),
    });
    found.holders.push(holderOf(repo, 'blob', blob));
  }
  return found;
}

/** The stash's entries, the newest first. */
function stashEntries(repo) {
  const tip = verified(repo, 'refs/stash');
  if (!tip) return [];
  const logged = lines(
    output(repo, ['log', '-g', '--format=%H %gs', 'refs/stash']),
  ).map((entry) => {
    const space = entry.indexOf(' ');
    return [entry.slice(0, space), entry.slice(space + 1)];
  });
  return logged.length > 0 ? logged : [[tip, 'a stash']];
}

/**
 * The newest of each line of commits only a reflog still knows, such as amended
 * ones.
 */
function reflogHeads(repo, reached) {
  const listed = output(
    repo,
    ['rev-list', '--parents', '--reflog', '--ignore-missing', '--stdin'],
    {
      input: reached.map((id) => '^' + id + '\n').join(''),
    },
  );
  const commits = lines(listed).map((entry) => entry.split(' '));
  const parents = new Set(commits.flatMap(([, ...of]) => of));
  return commits.map(([id]) => id).filter((id) => !parents.has(id));
}

/** Commits that hold the object id, of any type, so that it travels with the others. */
function holdersOf(repo, type, id) {
  if (type === 'commit') return [id];
  if (type !== 'tag') return [holderOf(repo, type, id)];
  const raw = output(repo, ['cat-file', 'tag', id]);
  const copy = line(repo, ['hash-object', '-w', '--stdin'], { input: raw });
  const [, target, kind] = raw.match(/^object ([0-9a-f]+)\ntype (\w+)\n/);
  return [holderOf(repo, 'blob', copy), ...holdersOf(repo, kind, target)];
}

/**
 * What the git folder of a linked worktree names apart from its branch: its
 * HEAD, its own refs, and, when its files were not read, what its index has
 * staged. The files in conflict there are left out of what was staged, and each
 * side of them is kept by itself.
 */
function adminCommits(main, gitDir, wasRead, states) {
  const admin = { ...main, env: { ...main.env, GIT_DIR: gitDir } };
  const found = lines(
    output(admin, [
      'for-each-ref',
      '--format=%(objecttype) %(objectname)',
      'refs/worktree',
      'refs/bisect',
      'refs/rewritten',
    ]),
  ).flatMap((entry) => holdersOf(main, ...entry.split(' ')));
  const head = verified(admin, 'HEAD^{commit}');
  if (head) found.push(head);

  const index = path.join(gitDir, 'index');
  if (wasRead || !lstat(index)) return found;
  const copy = path.join(fs.mkdtempSync(path.join(scratch, 'index-')), 'index');
  fs.copyFileSync(index, copy);
  const staged = withIndex(admin, copy);
  const entries = stagedEntries(staged);
  const sides = conflictSides(main, entries);
  if (sides.length > 0) {
    states.add('conflict');
    invoke(staged, ['update-index', '-z', '--index-info'], {
      input: entries
        .filter(({ stage }) => stage !== '0')
        .map(({ file }) => `0 ${zeroID}\t${file}\0`)
        .join(''),
    });
  }

  const tree = line(staged, ['write-tree']);
  const headTree = head ? verified(main, head + '^{tree}') : emptyTree(main);
  if (tree === headTree) return found;
  const parents = [...(head ? [head] : []), ...sides];
  return [...found, commit(main, tree, parents, 'Staged in a worktree\n')];
}

/** The commits of the worktrees besides the main one, and of what their git folders name. */
function worktreeCommits(main, listed, own, states) {
  const found = [];
  const read = new Set();
  for (const { path: at, head } of listed.slice(1)) {
    if (head && head !== zeroID) found.push(head);
    if (!own.has(at)) {
      if (placeOf(at) !== 'gone') states.add('outside-worktree');
      continue;
    }
    const dir = Buffer.from(at, 'latin1').toString('utf8');
    if (!lstat(path.join(dir, '.git'))) continue;
    const repo = openRepository(path.join(dir, '.git'), dir);
    read.add(line(repo, ['rev-parse', '--absolute-git-dir']));
    const held = snapshot(repo, dir, own);
    for (const state of held.states) states.add(state);
    if (!held.dirty) continue;
    const parents = held.head.commit ? [held.head.commit] : [];
    found.push(...held.sides);
    if (held.stagedTree !== held.headTree)
      parents.push(
        commit(repo, held.stagedTree, parents, 'Staged in a worktree\n'),
      );
    found.push(
      commit(
        repo,
        held.tree,
        parents,
        `Unfinished work in the worktree ${at.slice(workspace.length + 1)}\n`,
      ),
    );
  }

  const linked = linkedGitFolders(main.gitDir);
  for (const gitDir of linked)
    found.push(...adminCommits(main, gitDir, read.has(gitDir), states));
  for (const gitDir of [main.gitDir, ...linked]) {
    const names = [...request.pendingFiles, ...fetchedFiles];
    found.push(...pendingCommits(main, gitDir, names));
    for (const state of operationsIn(gitDir)) states.add(state);
    const admin = { ...main, env: { ...main.env, GIT_DIR: gitDir } };
    const head = verified(admin, 'HEAD^{commit}');
    checkModules(
      path.join(gitDir, 'modules'),
      submodulesOf(main, head),
      states,
    );
  }
  return found;
}

/**
 * The repository with its history also cut where the bench's clone cut it when
 * this one was made. A task that fetched the rest would else be taken to have
 * nothing to send of commits the bench lacks.
 */
function withBoundaryOfTheBench(repo) {
  const marker = path.join(repo.gitDir, madeMarker);
  const boundary = lstat(marker)?.isFile()
    ? fs.readFileSync(marker, 'latin1')
    : '';
  if (!boundary) return repo;
  const own = path.join(repo.gitDir, 'shallow');
  const cut = new Set(
    (boundary + (lstat(own) ? fs.readFileSync(own, 'latin1') : '')).match(
      commitIDs,
    ),
  );
  const both = path.join(scratch, 'shallow');
  fs.writeFileSync(both, [...cut].map((id) => id + '\n').join(''));
  return { ...repo, env: { ...repo.env, GIT_SHALLOW_FILE: both } };
}

/**
 * Gathers everything that exists nowhere else and prints it: "clean", "unsure"
 * for a folder with nothing to save that is not the clone the bench made, and so
 * says nothing of earlier saves, or "saved <commit>" with the codes of what a
 * resume will not make again, and a pack of that commit without what the bench
 * has.
 *
 * The codes are a fixed set the bench knows. A state that would else be dropped
 * without a word is saved, even with no other work, so that the saved commit can
 * say so. The pack stands by itself, with no delta against an object it leaves
 * out, and holds every object the commit reaches that the known commits' trees
 * lack, as the bench refuses any other.
 *
 * A commit is on GitHub only when the bench itself saw it there. Nothing the
 * clone says of its remotes counts, as the task could have changed that.
 */
function save() {
  openFolders();
  const gitDir = path.join(workspace, '.git');
  if (!lstat(gitDir)?.isDirectory()) {
    if (fs.readdirSync(workspace).length > 0)
      throw new Error('the folder holds files but no .git folder');
    fs.writeSync(1, 'unsure\n');
    return;
  }
  const repo = openRepository(gitDir, workspace);
  const listed = listedWorktrees(repo);
  const own = new Set(
    listed
      .slice(1)
      .map((worktree) => Buffer.from(worktree.path, 'latin1').toString('utf8'))
      .filter(
        (dir) =>
          dir.startsWith(workspace + '/') &&
          lstat(dir)?.isDirectory() &&
          fs.realpathSync(dir) === dir,
      )
      .map((dir) => Buffer.from(dir).toString('latin1')),
  );

  const main = snapshot(repo, workspace, own);
  const pushed = commitsAmong(repo, request.pushed ?? []);
  const local = localRefs(repo, pushed);
  const stashes = stashEntries(repo);
  const states = new Set(main.states);
  if (local.hasSymbolic) states.add('symbolic-ref');
  if (listed.length > 1) states.add('linked-worktree');
  const large = path.join(gitDir, 'lfs', 'objects');
  if (lstat(large) && fs.readdirSync(large).length > 0)
    states.add('lfs-objects');

  const head = main.head.commit ? [main.head.commit] : [];
  const tips = [
    ...head,
    ...local.tips,
    ...stashes.map(([id]) => id),
    ...main.sides,
    ...worktreeCommits(repo, listed, own, states),
  ];
  const resumed = stagedOnResume(repo, main);
  if (resumed.tree !== main.stagedTree) states.add('submodule-pointer');
  if (resumed.displaces)
    tips.push(commit(repo, main.stagedTree, head, 'Staged before the save\n'));
  const elsewhere = [
    ...local.left,
    ...tips.filter((id) => !local.tips.includes(id) && !head.includes(id)),
  ];
  const tracked = unpushedAmong(
    repo,
    trackingRefs(repo)
      .filter(({ type }) => type === 'commit')
      .map(({ id }) => id),
    [...tips, ...pushed],
  );
  elsewhere.push(...tracked);
  tips.push(...tracked);
  const orphaned = reflogHeads(repo, [...tips, ...pushed]);
  tips.push(...orphaned);

  const isWork =
    main.dirty ||
    local.holdsWork ||
    forcingStates.some((state) => states.has(state)) ||
    isUnpushed(repo, tips, pushed);
  if (!isWork) {
    const isTheClone = lstat(path.join(gitDir, madeMarker));
    fs.writeSync(1, isTheClone ? 'clean\n' : 'unsure\n');
    return;
  }

  const stashed = new Set(stashes.map(([id]) => id));
  const left = [
    ...new Set([...elsewhere.filter((id) => !stashed.has(id)), ...orphaned]),
  ].filter((id) => isUnpushed(repo, [id], pushed));

  const staged =
    resumed.tree !== main.headTree
      ? commit(repo, resumed.tree, head, 'Staged\n')
      : null;
  const manifest = {
    head: main.head.commit,
    branch: main.head.branch,
    staged,
    refs: local.refs,
    tags: local.tags,
    stashes,
    left,
  };
  const parents = [
    ...new Set([
      main.head.commit ??
        commit(repo, main.headTree, [], 'No commit was made yet\n'),
      ...(staged ? [staged] : []),
      ...tips,
      ...local.holders,
    ]),
  ];
  const payload = commit(
    repo,
    main.tree,
    parents,
    'Dash boxed work\n\n' +
      Buffer.from(JSON.stringify(manifest)).toString('latin1'),
  );

  const present = commitsAmong(repo, request.known ?? []).map((id) => '^' + id);
  fs.writeSync(1, ['saved', payload, ...[...states].sort()].join(' ') + '\n');
  invoke(
    withBoundaryOfTheBench(repo),
    ['pack-objects', '--revs', '--stdout', '--delta-base-offset', '-q'],
    {
      input: [payload, ...present].join('\n') + '\n',
      stdout: 'inherit',
    },
  );
}

/**
 * Writes refs to the packed-refs file of a new repository, where names that
 * differ only in case stay apart on a disk that does not tell them apart. The
 * names are the task's, so git checks each first.
 */
function writeRefs(repo, refs) {
  for (const [name, id] of refs) {
    const isPlain =
      name.startsWith('refs/') &&
      !name.startsWith('refs/remotes/') &&
      name !== savedRef &&
      !/[\n\0 ]/.test(name) &&
      objectID.test(id) &&
      invoke(repo, ['cat-file', '-e', id], { accept: [0, 1, 128] }).status ===
        0;
    if (!isPlain)
      throw new Error(`the saved ref ${native(name)} cannot be made`);
    invoke(repo, ['check-ref-format', native(name)]);
  }
  const sorted = [...refs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  fs.writeFileSync(
    path.join(repo.gitDir, 'packed-refs'),
    Buffer.from(
      '# pack-refs with: sorted \n' +
        sorted.map(([name, id]) => `${id} ${name}\n`).join(''),
      'latin1',
    ),
    { flag: 'wx' },
  );
}

/**
 * Points HEAD at branch. The name is written as the bytes it is, which need not
 * be text that could be an argument of git.
 */
function checkOutBranch(repo, branch) {
  if (!branch.startsWith('refs/'))
    throw new Error(`the saved branch ${native(branch)} cannot be made`);
  invoke(repo, ['check-ref-format', native(branch)]);
  fs.writeFileSync(
    path.join(repo.gitDir, 'HEAD'),
    Buffer.from(`ref: ${branch}\n`, 'latin1'),
  );
}

/** Puts back the branches, stashes, HEAD, index and files that the saved commit holds. */
function restore(repo) {
  const payload = verified(repo, savedRef + '^1');
  const message = output(repo, ['cat-file', 'commit', payload]);
  const manifest = JSON.parse(
    Buffer.from(
      message.slice(message.indexOf('\n\nDash boxed work\n\n') + 19),
      'latin1',
    ).toString('utf8'),
  );

  for (const tag of manifest.tags) {
    invoke(repo, ['hash-object', '-t', 'tag', '-w', '--literally', '--stdin'], {
      input: Buffer.from(tag, 'base64').toString('latin1'),
    });
  }
  writeRefs(repo, [
    ...manifest.refs,
    ...manifest.left.map((id) => [leftRefs + id, id]),
  ]);
  for (const [id, subject] of [...manifest.stashes].reverse()) {
    invoke(repo, ['stash', 'store', '-m', native(subject), id]);
  }
  if (manifest.branch) checkOutBranch(repo, manifest.branch);
  else invoke(repo, ['update-ref', '--no-deref', 'HEAD', manifest.head]);

  invoke(repo, ['read-tree', '--reset', '-u', payload + '^{tree}']);
  const staged = manifest.staged ?? manifest.head;
  invoke(
    repo,
    staged ? ['read-tree', '--reset', staged] : ['read-tree', '--empty'],
  );
  const ignored = output(repo, [
    'ls-files',
    '-o',
    '-i',
    '--exclude-standard',
    '-z',
  ]);
  if (ignored) {
    invoke(
      repo,
      [
        '--literal-pathspecs',
        'add',
        '--intent-to-add',
        '--force',
        '--pathspec-from-file=-',
        '--pathspec-file-nul',
      ],
      {
        input: ignored,
      },
    );
  }
  invoke(repo, ['update-ref', '-d', savedRef]);
}

/**
 * Makes the clone in a folder that holds only the bench's bundle of the default
 * branch and of the task's saved work, and the shallow file that goes with it.
 * With no template git makes no info folder, which tools expect to be there.
 */
function make() {
  const gitDir = path.join(workspace, '.git');
  const bundle = path.join(scratch, 'bundle');
  fs.copyFileSync(path.join(workspace, request.bundle), bundle);
  fs.rmSync(path.join(workspace, request.bundle));
  invoke({ env: environment(fixedSettings, {}) }, [
    'init',
    '--quiet',
    '--template=',
    workspace,
  ]);
  const shallow = path.join(workspace, request.shallow);
  let boundary = '';
  if (lstat(shallow)) {
    boundary = fs.readFileSync(shallow);
    fs.writeFileSync(path.join(gitDir, 'shallow'), boundary);
    fs.rmSync(shallow);
  }

  const repo = openRepository(gitDir, workspace);
  const remote = 'refs/remotes/origin/' + request.branch;
  invoke(repo, [
    'remote',
    'add',
    'origin',
    `https://github.com/${request.repository}.git`,
  ]);
  invoke(repo, ['config', 'remote.origin.tagOpt', '--no-tags']);
  fs.writeFileSync(path.join(gitDir, madeMarker), boundary);
  fs.mkdirSync(path.join(gitDir, 'info'), { recursive: true });
  const refspecs = [
    `+${remote}:${remote}`,
    ...(request.saved ? [`+${request.saved}:${savedRef}`] : []),
  ];
  invoke(repo, [
    'fetch',
    '--quiet',
    '--no-tags',
    '--no-write-fetch-head',
    '--update-shallow',
    bundle,
    ...refspecs,
  ]);
  invoke(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', remote]);

  if (request.saved) restore(repo);
  else invoke(repo, ['checkout', '--quiet', '--detach', remote]);
}

try {
  if (request.op === 'make') make();
  else if (request.op === 'save') save();
  else throw new Error('unknown request');
} catch (failure) {
  process.stderr.write(String(failure.message ?? failure));
  process.exitCode = 1;
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
