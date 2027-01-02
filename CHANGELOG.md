# Changelog

**Scope:** What each published version of Checkpoints' packages holds, newest first.

Each version's section is written by the pull request that changes the version, from the pull requests merged since the previous version; other pull requests don't edit this file.

## 0.0.34

- **A capture says when its Git doesn't start:** it answers the new outcome `GitUnavailable`, and the log holds the reason. Before, such a capture threw. An app that uses the module may not know the outcome yet. The next capture tries Git again (#380).
- **The oldest Linux that works is named:** the README says that the module's Git needs glibc 2.34 or newer, which Debian 12 and Ubuntu 22.04 have (#377).
- **The documents promise what the code does:** a restore that can neither finish nor be undone yet answers `HeldUp`, and the next call goes on with it; a checkpoint holds copies of the files, not the folder at one moment. The README, the architecture document and the API's comments now also say exactly what `asOf` and `paths` leave out, and that build output and installed packages are left out only where the folder's `.gitignore` files name them (#380).
- **Newer packages:** the module needs Desktop 0.0.102 or newer.

## 0.0.33

On a volume without hard links a restore puts files in place by copying them. Undoing such a restore is safer now (#362):

- **A copy that couldn't be written whole goes at once:** when the writing fails, as on a full disk, the restore removes the cut-off copy while it still knows that it is its own, and the original goes back. Before, a cut-off copy of an executable file stayed in the original's place.
- **A file someone emptied or shortened is kept:** a restore that was undone took such a file for its own cut-off copy and removed it. Now only a copy that holds the whole file counts as the restore's. Any other stays, and the original is kept beside it and named in the result.
- **For the apps that use the module:** a copy cut off by a power loss or a stopped app stays too, since nothing tells it from a file someone shortened, and so does one that another program holds past the last try to remove it. The restore still counts as rolled back. Where no file was before, the result names the copy itself in the folder `.`, so a file named there is either one that another program saved or such a copy, which may be incomplete.

## 0.0.32

- **A checkpoint is whole while another restore of the folder runs or stopped:** one folder can have two identities, and a checkpoint under one of them could miss the files that a restore under the other had just moved aside. A restore, and the end of one that stopped, now has the folder to itself, whatever name or identity leads to it: checkpoints and previews wait for it, and go on side by side otherwise. A restore that stopped is ended first (#360).
- **A restore leaves nothing in a folder that took the restored one's place:** when that happened while the restore was being prepared, its temporary files could land there and stay. The restore now checks the folder before each file it prepares, and removes its own folder from the other one while that is empty; checkpoints and restores of the other folder then go on. When it can't be removed, because it holds files already, as in a copy, or another program holds it, nothing there is touched, and the restore answers `HeldUp` (#364, #373).
- **A file saved during a restore is kept:** when another program held a file, the restore tried several times to remove it, but looked only once whether it was still its own file. A program that saved the file in between lost that work. The restore now looks again before each try, keeps a file that isn't its own and names it in the result. A file saved where nothing was before stays in place, and the result names it in the folder `.`, which means the restored folder itself (#359, #372).
- **A restore writes a file whole or not at all:** on a disk that fills up, a restore could put a shortened file in place and say it worked. It now fails before it changes anything in the folder (#361).
- **A whole checkpoint after a change of mode is whole:** after a checkpoint of single files in another mode, the next whole one walked only what had changed, so it could miss files or keep ones it should leave out. It now walks the whole folder (#363).
- **Undoing a rename by letter case works on Linux too:** where the system tells letter case apart, undoing a restore that had renamed a folder such as `Docs` to `docs` kept the folder's files beside it. The folder now gets its old name back (#359).
- **New answers, for the apps that use the module:**
  - A checkpoint, a preview and a restore answer `HeldUp` also while a stopped restore of the same folder under another identity can't be ended, and when the module can't find out whether a restore holds the folder, as after a disk error.
  - `finishRestore` answers `HeldUp` with no path, and `deleteFolder` answers `HeldUp`, when the folder of a stopped restore can't be looked up.
  - A checkpoint, a preview and a restore answer `FolderMissing` when the folder is missing at their turn, also when it comes back before they end; the next call looks again. So a preview and a restore answer it too when the checkpoint is missing as well, where they answered `CheckpointMissing`. A stopped restore that had begun to change the folder and can't be ended comes first, with `HeldUp`.
  - When another folder took the restored one's place while the restore was being prepared, and the restore's own folder there could be removed, the restore answers `MovedOn`, or `FolderMissing` when nothing is in its place.
  - For a restore that stopped while it was being prepared, a checkpoint of the other folder then goes on, where it answered `HeldUp`, and `finishRestore` answers `RolledBack`, where it answered `OtherFolder` or `FolderMissing`.
  - The files not put back can name the folder `.`, which means the restored folder itself. An older version can't read `.`: it refuses such an answer, and a saved note that holds one, which a later report writes anew. The files stay where they are.
- **Newer packages:** the module needs Desktop 0.0.100 or newer.

## 0.0.31

- **Folders with built Electron apps get checkpoints again:** an app built with Electron keeps its code in an `.asar` file, which Electron itself shows as a folder. A checkpoint of a folder that held one failed each time, so the folder got none. Such a file is now kept and restored byte for byte, like any other (#348).
- **A folder with too much new content is refused at once:** a checkpoint takes in at most 1 GiB of new and changed files. The module used to walk the whole folder before it said no, for each checkpoint again. It now adds up the sizes first and stops once they pass the limit: for a folder of 214,110 files with about 43 GB of large ones, the answer comes in at most 1.4 s on Windows, where it took 10 to 12.6 s, and in under 1 s on Linux and macOS. The size a refusal names is the size counted until then, so the folder may hold more (#347).
- **What a checkpoint takes now:** one that reads the whole folder also counts it first. In that folder of 214,110 files this made it 9.1 s rather than about 6 s on Linux, and 20 to 25 s rather than 14 to 16 s on Windows, when every file counts; a folder of a few thousand files pays at most a few tenths of a second. While a folder is watched, only the changed files are counted (#347).
- **The log says why a checkpoint failed:** its line gives the error's name and code, never its message, which may hold a path (#348).
- **Newer packages:** the module needs Desktop 0.0.97 or newer.

## 0.0.30

- **A restore brings back a folder's old letter case:** when only the letter case of a folder's name had changed, such as `Docs` to `docs`, and the folder held other folders, a restore left the later name. It now renames the folder back with everything in it, and a restore that can't finish gives it the later name again. The restore checks at each step that the folder is still the one it was planned on, so a folder another program put in its place is left alone and the restore stops (#324).

## 0.0.29

- **A compare names only what changed:** with Git's watch on a folder, a compare with a checkpoint could also name files as deleted that nobody touched. A preview of a whole checkpoint then planned to write them too, so the restore after it answered `MovedOn` and restored nothing. Both checkpoints were right, so nothing needs a repair (#330).
- **The newest checkpoint stays on top after the clock was corrected:** a checkpoint taken while the computer's clock was ahead stayed the newest one after the clock was set right and the app restarted, and the next ones went below it. A new checkpoint now always comes after those the folder has (#325).
- **Newer packages:** the module needs Desktop 0.0.89 or newer.

## 0.0.28

- **A folder that was a file keeps its files:** when a file became a folder and a checkpoint of only some paths was taken in between, the next whole checkpoint could leave out that folder's files, and a restore to it could then delete them. An index that already mixes the two is read without the old file, and the next checkpoint writes everything again. A checkpoint that was already taken without the files stays as it is (#323).
- **Newer packages:** the module needs Desktop 0.0.88 or newer.

## 0.0.27

- **Memory comes back sooner:** the process that reads a folder's checkpoints for the module ends 30 seconds after its last use, where it stayed for 10 minutes with up to about 84 MB for each folder in use. The next read starts a new one (#245).
- **No early comparing:** a folder's checkpoints are no longer compared with each other before 10 MiB of new ones have come. The size counted the space small files take on the disk, and on macOS at times more than a file holds, so the comparison could run too early and cost time (#304).
- **Newer packages:** the module needs Desktop 0.0.82 and Context 0.0.24 or newer.

## 0.0.26

- **A faster quit on Windows:** quitting an app that watches a folder no longer takes 3 s longer. The module asks Git's file watcher to quit when a folder's watch closes, rather than waiting until Desktop ends it. A watcher that doesn't quit is still ended after those 3 s, and one that another program runs for the same folder isn't asked (#300).
- **The app's own databases stay closed:** a checkpoint, a compare or a restore of a folder that holds the app's databases never opens them, since on Linux and macOS that dropped SQLite's lock. They count as files that couldn't be read, with the reason `Denied`, and a restore never puts back such a database or an old `-wal`, `-shm` or `-journal` file beside one (#297).

## 0.0.25

- **A delete says where files may be left:** when a stopped restore is given up and its record can't be read, `leftFolders` names the folders that may still hold what it had moved aside (#291).
- **An app's runtime part hears it too:** `CheckpointsService.onFilesNotPutBack` tells which files a restore couldn't put back and in which folder they are, also when a later call finishes or undoes a stopped restore (#293).

## 0.0.24

- **Your changes stay when a restore is finished or undone:** a file you edited, replaced or added since is never deleted or overwritten. A version that can't go back to its place is in the folder "Files not put back" (#272).
- **Files that couldn't be put back are named:** the result of a restore and the new event `checkpoints.filesNotPutBack` say which folder they are in, the event also for a restore that ends later (#281).
- **A deleted folder stays deleted:** a stopped restore no longer makes its folder again, and goes on once the folder is back (#273).
- **A stopped restore survives a new drive number:** it finds its folder again after a restart, or after its drive was connected again, and goes on (#284).
- **A stopped restore can be finished on request:** the storage list says which folders have one, and `checkpoints.finishRestore` finishes or undoes it and says how that ended (#274).
- **Checkpoints can be deleted despite a stopped restore:** only when the caller chooses it with `givesUpRestore`, and the files the restore had moved aside go to "Files not put back" first (#274).
- The `@noldova/context.*` peers start at 0.0.21, up from 0.0.20 (#275).

## 0.0.23

- The first checkpoint of a large folder is faster, and leaves nothing out. A capture stores each file whole, without comparing it with the file before it: 1,000 MiB of text took 10 s instead of 17 on Windows, 5 instead of 12 on Linux and 5 instead of 10 on macOS. The weekly clean-up compares the files in the background, with one thread and a memory limit, so files that are alike take little space again. It does that only once a store has grown by 10 MiB, or by a tenth if that's more, and one that was stopped waits before its next try. Until its first full clean-up, a new store can be larger than before. `housekeeping.json` is now at format version 2; version 1 is still read (#1).
- Every wait on a folder's files that stop answering ends, so a drive that no longer answers can't hold a capture, a compare, a restore's preview or the read of a file for good (#265).
- The module takes Noldova Desktop 0.0.76 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.76, up from 0.0.70 (#256, #262, #264, #267).

## 0.0.22

- The new `checkpoints.deleteStorage` method, with its `DeleteStorageRequest` and `CheckpointsService.deleteStorageAsync`, a new abstract member, deletes a folder's checkpoints by the folder's identity alone. So an app can delete the checkpoints of a folder whose path it no longer knows, and nothing in the folder itself is read or changed. It answers `HeldUp`, and deletes nothing, while a restore of the folder stopped partway still needs them, or when the restore's record can't be read (#258).
- The module takes Noldova Desktop 0.0.70 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.70, up from 0.0.47 (#225, #227, #229, #231, #233, #238, #240, #242, #244, #249, #252, #254).

## 0.0.21

- A folder's watch, Git's fsmonitor daemon on macOS and Windows, no longer runs until the module stops once the app stops using the folder. The new `checkpoints.releaseFolder` method, with its `ReleaseFolderRequest` and `CheckpointsService.releaseFolderAsync`, ends the folder's watch and Git's readers of its store in the folder's turn, and keeps its checkpoints; the folder's next whole capture starts a new watch. A watch no capture or compare has used for 30 minutes closes the same way, so a folder an app never releases doesn't keep its daemon either (#221).
- The module takes Noldova Desktop 0.0.47 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.47, up from 0.0.44 (#217, #219).

## 0.0.20

- The module takes Noldova Desktop 0.0.44 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.44, up from 0.0.43 (#211).

## 0.0.19

- A whole restore preview uses the folder's watch instead of walking the whole folder. Where the watch vouches for the rest of the folder, the preview walks only the paths that differ between the checkpoint and the watch's base, the paths the watch saw change, and the paths either side couldn't read or kept as too large. It takes the rest of the folder from the base, so a preview of a large folder no longer lists every folder in it. The plan, its state included, is the one a whole walk gives. With no watch, before the watch has a base, once it missed changes, or when an ignore rule's change reaches the walked paths, the preview walks the whole folder as before. A whole capture keeps what its walk left out in `kept.json` in the folder's store, and the first capture after an upgrade walks the whole folder once to write it (#103).
- The module takes Noldova Desktop 0.0.42 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.42 (#205).

## 0.0.18

- Checkpoints refuses the person's home folder itself, or a folder above it such as the file system's root. A capture, a compare, a restore preview and a restore of it answer the new `HomeFolder` outcome of `CaptureOutcome`, `CompareOutcome`, `PreviewOutcome` and `RestoreOutcome` at once. They walk nothing and start no watch, so on macOS they never make the system ask for access to Desktop, Documents or Downloads. A folder inside the home folder is checkpointed as before. An interrupted restore of the home folder that an earlier version left in its store is recovered only by a list, a read or a folder's delete (#194).
- The module takes Noldova Desktop 0.0.41 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.41 (#187, #191, #197).

## 0.0.17

- A walk of a folder fails with `FolderWalkStalledException`, naming the folder and the limit, when no file or folder in it answers within 60 seconds, each entry the walk reaches starting the limit again. So a file system call that never returns, as on a hung network drive, no longer holds the folder's operations, nor a restore's walk of what it set aside, which no cancel stops. `FolderWalkStalledException` is new in the API (#179).
- A restore request with `withUndo` gets, with `Restored`, the plan that undoes the restore: the checkpoint taken before it, at only the paths it changed. An app offers the undo without previewing again. Both fields are written only when set, so older callers and modules still read each other (#180).

## 0.0.16

- After a burst of changes, a capture keeps using the folder's watch. When the watch ended as the capture asked it what changed, as when its daemon exited or stopped answering, the capture logs why, waits for the old daemon to stop and starts the watch again before its own walk, so the capture after it walks only what changed. A change to a `.gitignore` or to a repository's `.git` makes the watch forget its base, as a "may have missed changes" answer does, and keeps the daemon, rather than ending the watch (#176).
- A file a capture read is not read again once it settles: the index takes each capture's own start, including one that walked only what the watch saw or only given paths. An entry carried unread that was within two seconds of the earlier start is smudged, as Git smudges a racily clean entry, so only that file is read again (#176).
- A watched walk and a capture's read phase look each path up in sets rather than going through every path the watch saw, so neither costs more than a whole walk of the folder. On the Windows test machine, with 82,000 paths, reading 14,000 new files went from 19.9 s to 6.0 s, and the capture after them read no file again rather than 14,000 (#176).
- A watch that fails to close, as when its link's folder can't be removed, is logged with the folder's identity, at the next whole capture, when the folder's store is deleted and when the module stops, rather than going unhandled (#176).
- The module takes Noldova Desktop 0.0.38 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.38 (#174).

## 0.0.15

- Checkpoints reports its running work to Noldova Desktop with `beginWork`, so the question before an update restart or a quit lists it, such as "Saving a checkpoint of <folder>." A capture, a restore and a folder's delete are reported while they run in their folder's queue, and each housekeeping pass while it runs; a list, a compare, a read, a restore preview and a storage read report nothing. Stopping that work cancels the operation as a cancel request would, leaving no checkpoint from a stopped capture, and a stopped housekeeping pass logs nothing (#170).
- The module takes Noldova Desktop 0.0.36 or later: `module.json`'s `noldovaDesktop` range and the `@noldova/desktop.*` peers start at 0.0.36 (#150).
- The packages take `@noldova/context.*` 0.0.20 or later: their context peers are `>=0.0.20 <0.1.0`, so an app that installs Checkpoints moves its context packages to 0.0.20 with it (#168).

## 0.0.14

- The module takes `@noldova/context.*` 0.0.18 or later again, as before 0.0.13, so an app still on context 0.0.18 can install it.

## 0.0.13

- Following the ignore files is now on by default: a capture leaves out what the folder's `.gitignore` files leave out, so a nested clone's ignored build output, such as `node_modules`, no longer counts toward the 1 GiB limit or fills the store. The setting was off by default before, and an "off" that was the default is not stored, so it now reads as on: anyone who had it off and wants it off should turn it off again.
- A file over the 10 MiB read limit compares as unchanged while its size, its modification and change times and its file id stay as a checkpoint recorded them; it compared as unknown between every two checkpoints before. A checkpoint that keeps such a file is written as `checkpoint.json` format version 6, which an older module refuses to read: it still captures the whole folder, but fails to list the folder's checkpoints and fails a compare, preview, restore or capture of given paths that reads that checkpoint, until it is updated again. Every other checkpoint stays version 5, and nothing in the store is changed or lost.
- A whole capture with a live watch of the folder walks only the paths the watch saw change since the newest checkpoint, and takes the rest from that checkpoint, as a compare does; it walks the whole folder when the watch can't answer, after another checkpoint became the newest, and when a folder that came or went changes the ignore files or repositories in it. A capture of an unchanged folder of 50,000 files took about 0.1 s on macOS, 0.4–0.5 s on Linux and 0.2–1.3 s on Windows on the test machines, against several seconds for a whole walk.
- The module takes Noldova Desktop 0.0.32 or later and `@noldova/context.*` 0.0.19 or later.

## 0.0.12

- A comparison through the watch of the folder keeps the watch when the shipped Git's fsmonitor daemon answers that anything may have changed: it walks the whole folder for that comparison and the ones after it until the next whole capture, and no longer starts a new daemon at each capture. The daemon starts with the real paths of the folder and the store, so on macOS a folder or store reached through a link, such as the temporary folder under `/var`, is watched: it lost its watch at every capture, and each capture took about 2 s more.
- A watch whose fsmonitor daemon fails to start now closes the link to it, removing the link's folder from the temporary folder, and fails with the start's error. A folder or store that goes away while the watch opens fails before anything opens.
- The module takes Noldova Desktop 0.0.31 or later.

## 0.0.11

- A comparison of a checkpoint with the folder walks only the paths that changed since the newest whole capture, through a watch of the folder by the shipped Git's fsmonitor daemon, on Linux, macOS and Windows; `CompareResult.method` says whether it used the watch or walked. It walks the whole folder, as before, when the watch can't answer: before the first whole capture, after a change to an ignore file or a repository's `.git`, on a network or FUSE file system, or when the daemon doesn't answer within 5 s.
- A comparison of a checkpoint captured with paths with the folder reads and reports only those paths and the folders above them that its restore would put back, so it shows what its restore would change: on a folder of 20,000 files it took 5.7 s on Linux and 14.2 s on Windows and listed every other file as added, and now takes 0.08 s and 0.25 s.
- The module takes Noldova Desktop 0.0.29 or later.

## 0.0.10

- A comparison of two checkpoints now lists only the files that differ between them, from one `diff-tree` of their commits, rather than both whole trees: on a folder of 300,000 files it took 3.8 s on Linux, 0.9 s on macOS and 4.4 s on Windows, and now takes 0.09 s, 0.04 s and 0.83 s.
- A capture writes only what changed since the store's newest checkpoint, when the index was written for it, rather than every path; a capture of 15 paths in a folder of 300,000 files writes 15 entries, and takes 1.1 s on Linux, 0.6 s on macOS and 5.3 s on Windows.
- A preview and a restore of 15 paths in that folder took 4.9 s and 19.2 s on Linux, and now take 0.5 s and 2.0 s; on Windows, 6.5 s and 26.0 s, now 1.6 s and 7.9 s.
- Reading the folder's index is faster: 0.3 s on Linux for 300,000 entries, where it took 1.9 s.
- A comparison with the folder now still walks the whole folder.

## 0.0.9

- A preview, plan or restore of given paths, and a read of one path, now list only those paths of the checkpoint and the folders above them, rather than its whole tree, so they take far less time on a large checkpoint:
  - each path is taken as written, so `*`, `?` and `[` in a name are names, not patterns;
  - many paths are listed in as many Git commands as keep each one's paths under 16,000 characters;
  - a folder above the paths that the checkpoint holds only through other files stays a folder, so a restore keeps it and a plan puts it back where a file now is, as with the whole tree.
- Reading a checkpoint's whole tree, as a comparison of two checkpoints does, now takes time in step with its files: on a folder of 300,000 files, comparing two whole checkpoints took 347 s on Linux and now takes 9 s, and previewing and restoring 15 of its paths took 225 s and 382 s and now take 8 s and 30 s.
- Each capture logs one line with its outcome and each phase's time (the wait for its folder, recovery, opening the store, the walk, reading the index, the records, reading the files, the commit and writing the index), with the paths walked, the files read and the bytes read; a capture stopped in its folder's queue, or whose recovery fails, logs its line too.
- Each housekeeping pass logs one line with its outcome (done, not enough free space, failed or stopped) and each step's time.

## 0.0.8

- Every wait on a Git process now has a bound, so a Git command that stops reading its input, or closes it while it keeps running, no longer holds a capture or a restore for good:
  - a command's limit or its caller's cancel fails the operation at once; the module then waits for the process's exit, and for its work to settle, a bounded time each, and logs a process that hadn't exited by then;
  - `fast-import` and the restore's long `cat-file` read stop when idle past a limit that starts again on each write taken and each part of output read, so a slow but moving command keeps running;
  - a command stopped at its limit logs "Git's X was stopped at its limit of N ms, with no answer within it."
- A request waiting for its folder fails at once when it is cancelled, and the requests after it keep their order.

## 0.0.7

- A capture of given paths, and a preview or restore of a checkpoint limited to paths, read only those paths, everything under one that is a folder, and the folders above them, rather than walking the whole folder and keeping only the paths, so they take as long as the paths do, however large the rest of the folder is:
  - each folder above the paths is listed once, for its `.gitignore` and its nested repositories, without reading its other entries; a path under a folder above it that the ignore files ignore, or that holds a repository, is left out as a whole capture leaves it out;
  - the `.gitignore` files and nested repositories' folders outside the paths and the folders above them are kept as the last checkpoint had them, and a folder inside or above the paths that is gone keeps none;
  - a restore never removes a folder above the paths whose other entries it didn't read.
- `checkpoint.json` goes to format version 5, with `ignoreRules.paths`, the paths a checkpoint's ignore rules hold for, `null` for the whole folder; a paths capture with no earlier checkpoint that followed the ignore files records its paths, one after a paths checkpoint that did adds its paths to that checkpoint's, and a compare or restore takes a path outside them as one the checkpoint knows nothing about. Version 4 records read as rules for the whole folder.

## 0.0.6

- A module that uses checkpoints can find its service with the protocol alone, even when the app holds another copy of the protocol:
  - `@noldova/checkpoints.protocol` exports `CheckpointsService`, the abstract service that `@noldova/checkpoints` still re-exports, and `CheckpointsNames`, with the service's name, `CheckpointsNames.service`, and its brand, `CheckpointsNames.serviceBrand`, `Symbol.for("noldova.checkpoints.service.v1")`;
  - every instance carries the brand, and `CheckpointsService.is(value)` is true only for an object whose brand is `true`, so `context.findService(CheckpointsNames.service, t => CheckpointsService.is(t))` takes the service where `getService` with the class's `instanceof` check throws for an instance of another copy.
- A capture of given paths after a restore that recovered its folder keeps the empty folders, unread paths and links outside its paths, rather than losing them, so a compare no longer shows those folders as `Deleted`: the module's index names the checkpoint its capture took, and a paths capture reads what lies outside its paths from that checkpoint's record.

## 0.0.5

- A capture can be limited to given paths, so an app that changes a few files itself, such as a discard in a source control app, takes its checkpoint without waiting for or being refused by the rest of a large folder.
  - `CaptureRequest.paths` holds the paths, relative to the folder with `/` between names, each matching the module's own path exactly, letter case and Unicode normalisation included; `null`, the default and what a request without the field reads as, captures the whole folder.
  - The checkpoint holds the given paths, and everything under one that is a folder, as the capture reads them, an absent one as absent, and every other path as the last checkpoint had it, so a compare with the checkpoint before shows only the given paths changing.
  - The 1 GiB limit and the free space count only what the capture reads.
  - A preview or restore of such a checkpoint changes only paths at or under its paths, even when it names no paths or wider ones, and the restore's own `Before restore` checkpoint takes only those paths and any folder above them the restore puts back.
  - `checkpoint.json` goes to format version 4, with `paths`; version 2 and 3 records read as whole-folder checkpoints.
- A folder too large to capture whole no longer blocks every capture: a capture of given paths that fit is taken after a whole one is refused as over 1 GiB.
- Checkpoints needs Noldova Desktop 0.0.21 or later and context's packages 0.0.18 or later:
  - `@noldova/checkpoints` takes `@noldova/desktop.protocol` and `@noldova/desktop.runtime` at `>=0.0.21 <0.1.0`, and `module.json`'s `noldovaDesktop` is `>=0.0.21 <0.1.0`;
  - both packages take `@noldova/context.core`, `@noldova/context.exceptions` and `@noldova/context.json` at `>=0.0.18 <0.1.0`.

## 0.0.4

- A turn no longer has to wait for its checkpoint: `CaptureRequest.asOf`, the time the turn started, lets the app take it in the background once the turn is under way or done, and the checkpoint keeps the folder as it was at `asOf`.
  - A file whose modification or change time is at or after `asOf` less two seconds keeps the copy the last checkpoint had, or is left out when that one didn't hold it; so does a file deleted, rewritten or changing while the capture reads it.
  - `Checkpoint.earlierPaths` and `RestorePlan.earlierPaths` name the paths kept as the checkpoint before had them, so a preview can say those copies are from before the turn.
  - `checkpoint.json` goes to format version 3, with `earlierPaths`; a version 2 record reads as one with none.
- A checkpoint leaves out what doesn't belong in one, at fixed limits:
  - a file over 10 MiB isn't read: it is listed as too large, as `KeepReason.TooLarge` or `UnreadReason.TooLarge`, a preview keeps it as `TooLarge`, and a restore leaves it as it is;
  - a capture whose new and changed files come to over 1 GiB answers `CaptureOutcome.TooLarge`, with the size and the limit, and takes no checkpoint;
  - a restore whose checkpoint taken before it would add over 1 GiB answers `RestoreOutcome.TooLarge`, with `contentSize` and `contentLimit`, and changes nothing.
- A folder deleted or renamed while it is walked answers `FolderMissing` from capture, compare, preview and restore, instead of a raw `ENOENT`.
- A folder's identity must be lower case: the protocol refuses an identity with an upper-case letter, so one identity names one store and one queue on every file system.
  Before, on Windows and macOS, `Case-1` and `case-1` shared one store but held separate queues, so a delete could move the store during a capture.
- A restore that fails while staging, and can't then remove what it staged, holds the folder up, raising `checkpoints.restoreHeldUp`, instead of throwing; each later operation on the folder tries the removal again first.
- Each housekeeping pass removes the reference locks a stopped Git command left, so its `pack-refs` no longer fails on them and the store's packs no longer pile up.
- A restore journal record is written whole or not at all: an append that fails cuts the journal back to its length before the append.
- Each Git package's `package.json` names the upstream source of its build, `sourcePages` and `sources`, each file by address, size and SHA-256, so an app that ships it can point to its complete corresponding source.
- Checkpoints needs Noldova Desktop 0.0.17 or later and context's packages 0.0.12 or later:
  - `@noldova/checkpoints` takes `@noldova/desktop.protocol` and `@noldova/desktop.runtime` at `>=0.0.17 <0.1.0`, and `module.json`'s `noldovaDesktop` is `>=0.0.17 <0.1.0`;
  - both packages take `@noldova/context.core`, new as a peer, `@noldova/context.exceptions` and `@noldova/context.json` at `>=0.0.12 <0.1.0`.

## 0.0.3

- The six Git packages hold Git v2.56.1, which fixes CVE-2026-111760, CVE-2026-113408, CVE-2026-114466, CVE-2026-114467, CVE-2026-114469 and CVE-2026-105437.
  - Windows, `win32-x64` and `win32-arm64`: MinGit from Git for Windows v2.56.1.windows.1, in place of v2.56.0.windows.4.
  - macOS and Linux, `darwin-x64`, `darwin-arm64`, `linux-x64` and `linux-arm64`: dugite-native v2.56.1, in place of v2.56.0-2.
    The Linux arm64 build still reports itself as `git version 2.56.1.dirty`, as the README says.
- `@noldova/checkpoints.protocol`'s models, and the module's stored records, read their JSON through `@noldova/context.json`'s `JsonReader`.
  - A malformed form now rejects with context's `JsonException`, with its message and path.
    A value the model refuses still rejects with `ProtocolException`.
  - A `checkpoints.*` request that isn't its method's form is answered as `InvalidParams`, with the `JsonException`'s message, instead of as `Internal`.
  - The protocol no longer exports `JsonObjectReader`, `JsonObject`, `JsonValue`, `FieldNotABooleanException`, `FieldNotAListException`, `FieldNotANumberException`, `FieldNotANumberOrNullException`, `FieldNotAStringException`, `FieldNotAStringListException`, `FieldNotAStringOrNullException`, `MissingFieldException`, `NotAnObjectException` or `UnknownFieldException`.
    The module no longer has `StoreFieldNotABooleanException` or `StoreFieldNotAStringListException`.
  - Both packages take `@noldova/context.json` as a peer, `>=0.0.7 <0.1.0`.
- A `checkpoints.*` request whose form is right, but which holds a value its model refuses, is answered as `InvalidParams`, with the refusal's message, instead of as `Internal`.
- The packages are built and tested against Noldova Desktop 0.0.2's `@noldova/desktop.protocol` and `@noldova/desktop.runtime`.
  - `@noldova/desktop.runtime` 0.0.2 takes `@types/node` `>=26.6.6 <27.0.0` as an optional peer.
  - The module's own peer range for both stays `>=0.0.1 <0.1.0`.

## 0.0.2

- `@noldova/checkpoints` and `@noldova/checkpoints.protocol` each hold a `README.md`, which npm shows as the package's page.
  The build refuses to pack either package without one.
- `@noldova/checkpoints` takes a write to a Git command's input that macOS fails as no longer connected, `ENOTCONN`, as the command having ended early, as it takes a broken pipe, `EPIPE`.
  On macOS, a read whose Git command stopped reading once it had what it needed no longer fails; a command's exit still says what went wrong.
- The six Git packages hold the same Git builds as 0.0.1; the eight packages move together.

## 0.0.1

- The first version of `@noldova/checkpoints` and `@noldova/checkpoints.protocol`, under the MIT License, and of the six `@noldova/checkpoints.git.<os>-<arch>` packages, under the licences of the Git builds they hold.
  The eight packages move together.
- `@noldova/checkpoints` holds `module.json` and the runtime part, and exports `./runtime`.
  - `./runtime` exports `StoreAnswersMismatchException` and `TreeLineMalformedException`, the two `StoreException` subclasses a compare, a read, a preview or a restore can reject with.
  - `GitManifestInvalidException` is also the cause when the Git build's manifest isn't JSON or can't be read; for a manifest Node refused while the module looked for the build, its `manifestFile` is the manifest as the module asked for it, `@noldova/checkpoints.git.<platform>-<arch>/package.json`.
  - A compare, a preview or a restore of a checkpoint whose ignore file the store lacks, or gives as something other than a file's content, rejects with `StoreObjectMissingException` or `StoreObjectNotABlobException` instead of reading that ignore file as empty.
  - The runtime part publishes its service and registers its methods before it starts its background work, so an activation that fails there leaves nothing running.
- `@noldova/checkpoints.protocol` holds the requests, results and events of the runtime methods, with the folders and checkpoints they name.
  - The last constructor parameter of `UnreadPath(path, reason, code)`, `PreviewRequest(folder, checkpoint, paths)` and `RestorePlan(..., state, paths)` is required, passed as `null` for none.
  - `JsonObjectReader` reads a list of text with `readStringList`, and one that may be `null` with `readStringListOrNull`; both refuse a missing field.
  - `InvalidRelativePathException`'s message for a scope path that breaks only the `\` rule names that rule.
- A checkpoint's `checkpoint.json` is at format version 2, which keeps each unread path's `code`; the module also reads version 1, which holds no `code`, as paths with none.
- Both packages' `@noldova/context.exceptions` peer is the range `>=0.0.7 <0.1.0`.
- Each Git package holds one target's upstream Git build, MinGit on Windows and dugite-native's on macOS and Linux, with every bundled component's licence in its `licenses/` folder, and names the upstream source each build came from.
- Each Git package names every file of its build in `noldovaDesktop.unpacked`, so Noldova Desktop unpacks them, and the module runs Git from those unpacked copies in a packaged app.
