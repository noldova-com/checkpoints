/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { CaptureMode } from "@noldova/checkpoints.protocol";
import { Exception, type ExceptionOptions } from "@noldova/context.exceptions";
import type { IRuntimePart, IRuntimePartContext, ModuleActivationException } from "@noldova/desktop.runtime";

/**
 * The base of every exception the checkpoints module defines. Its subclasses: {@link FolderWalkStalledException}, {@link GitException}, {@link GitManifestInvalidException},
 * {@link GitMissingException} and {@link StoreException}. A failure of the system itself, such as a store the system won't let it move
 * aside, passes as Node's own error where a member says so.
 *
 * @example
 * ```ts
 * import { FolderReference, ListRequest } from "@noldova/checkpoints.protocol";
 * import { CheckpointsException, CheckpointsService } from "@noldova/checkpoints/runtime";
 *
 * export async function listAsync(checkpoints: CheckpointsService): Promise<void> {
 *   try {
 *     await checkpoints.listAsync(new ListRequest(new FolderReference("project-1", "/work/project")));
 *   }
 *   catch (error) {
 *     console.log(error instanceof CheckpointsException);
 *   }
 * }
 * ```
 */
export declare abstract class CheckpointsException extends Exception {
  /**
   * Initializes the message and the cause for a subclass.
   *
   * @param message The exception's message.
   * @param options The failure that caused it, if any.
   * @example
   * ```ts
   * import { CheckpointsException } from "@noldova/checkpoints/runtime";
   *
   * export class ProbeException extends CheckpointsException {
   *   public constructor() {
   *     super("The probe failed.");
   *   }
   * }
   * ```
   */
  protected constructor(message: string, options?: ExceptionOptions);
}

/**
 * Thrown when a Git command the module ran didn't succeed; the operation it was part of fails as a whole and leaves no checkpoint.
 * Its subclasses: {@link GitExitedException} and {@link GitStoppedException}.
 *
 * @example
 * ```ts
 * import { GitException, GitExitedException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new GitExitedException("fast-import", 128, "fatal: broken stream");
 * console.log(exception instanceof GitException, exception.command, exception.errors);
 * ```
 */
export declare abstract class GitException extends CheckpointsException {
  /**
   * The Git command, such as `"fast-import"`.
   */
  public abstract readonly command: string;

  /**
   * What the command wrote to its error output.
   */
  public abstract readonly errors: string;

  /**
   * Initializes the message and the cause for a subclass, which holds the command's facts.
   *
   * @param message The exception's message.
   * @param options The failure that caused it, if any.
   * @example
   * ```ts
   * import { GitException } from "@noldova/checkpoints/runtime";
   *
   * export class ProbeGitException extends GitException {
   *   public override readonly command: string = "cat-file";
   *   public override readonly errors: string = "";
   *
   *   public constructor() {
   *     super("Git's cat-file failed.");
   *   }
   * }
   * ```
   */
  protected constructor(message: string, options?: ExceptionOptions);
}

/**
 * Thrown when a Git command the module ran exited with a code other than success.
 *
 * @example
 * ```ts
 * import { GitExitedException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new GitExitedException("fast-import", 128, "fatal: broken stream");
 * console.log(exception.message, exception.exitCode);
 * ```
 */
export declare class GitExitedException extends GitException {
  /**
   * The Git command, such as `"fast-import"`.
   */
  public override readonly command: string;

  /**
   * What the command wrote to its error output.
   */
  public override readonly errors: string;

  /**
   * The command's exit code.
   */
  public readonly exitCode: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param command The Git command.
   * @param exitCode The command's exit code.
   * @param errors What the command wrote to its error output.
   * @example
   * ```ts
   * import { GitExitedException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: GitExitedException = new GitExitedException("fast-import", 128, "fatal: broken stream");
   * ```
   */
  public constructor(command: string, exitCode: number, errors: string);
}

/**
 * Thrown when the module stopped a Git command, at its time limit or as a signal asked, before it exited.
 *
 * @example
 * ```ts
 * import { GitStoppedException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new GitStoppedException("cat-file", "");
 * console.log(exception.message);
 * ```
 */
export declare class GitStoppedException extends GitException {
  /**
   * The Git command, such as `"cat-file"`.
   */
  public override readonly command: string;

  /**
   * What the command wrote to its error output, which may be empty.
   */
  public override readonly errors: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param command The Git command.
   * @param errors What the command wrote to its error output.
   * @example
   * ```ts
   * import { GitStoppedException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: GitStoppedException = new GitStoppedException("cat-file", "");
   * ```
   */
  public constructor(command: string, errors: string);
}

/**
 * The cause of the `ModuleActivationException` activation rejects with when the Git build for the running system,
 * `@noldova/checkpoints.git.<platform>-<arch>`, isn't installed.
 *
 * @example
 * ```ts
 * import { GitMissingException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new GitMissingException("@noldova/checkpoints.git.linux-x64", new Error("Cannot find package"));
 * console.log(exception.message, exception.packageName, exception.cause);
 * ```
 */
export declare class GitMissingException extends CheckpointsException {
  /**
   * The name of the missing package.
   */
  public readonly packageName: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param packageName The name of the missing package.
   * @param cause The failure that showed it missing.
   * @example
   * ```ts
   * import { GitMissingException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: GitMissingException = new GitMissingException("@noldova/checkpoints.git.linux-x64", new Error("Cannot find package"));
   * ```
   */
  public constructor(packageName: string, cause: Error);
}

/**
 * The cause of the `ModuleActivationException` activation rejects with when the installed Git build's manifest isn't JSON, can't
 * be read, or doesn't name the build's program, exec path and path as text.
 *
 * @example
 * ```ts
 * import { GitManifestInvalidException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new GitManifestInvalidException("/app/git/package.json", new Error("GitPackage.noldova.git.path: The field is required."));
 * console.log(exception.message, exception.manifestFile, exception.cause);
 * ```
 */
export declare class GitManifestInvalidException extends CheckpointsException {
  /**
   * The manifest's path, or, for a manifest Node refused while it looked for the build, the manifest as the module asked Node for
   * it, `@noldova/checkpoints.git.<platform>-<arch>/package.json`.
   */
  public readonly manifestFile: string;

  /**
   * Formats the exception's message from its facts and the cause's message.
   *
   * @param manifestFile The manifest's path, or the manifest as the module asked Node for it.
   * @param cause Why the manifest can't be read.
   * @example
   * ```ts
   * import { GitManifestInvalidException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: GitManifestInvalidException = new GitManifestInvalidException("/app/git/package.json", new Error("GitPackage.noldova.git.path: The field is required."));
   * ```
   */
  public constructor(manifestFile: string, cause: Error);
}

/**
 * Thrown when a walk of a folder, or a read of its files, stops because no file or folder in it answered within the idle
 * limit, as when a file system call on a hung network drive never returns; each entry reached, and each part of a file
 * read, starts the limit again.
 *
 * @example
 * ```ts
 * import { FolderWalkStalledException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new FolderWalkStalledException("/work/project", 60000);
 * console.log(exception.message);
 * ```
 */
export declare class FolderWalkStalledException extends CheckpointsException {
  /**
   * The folder whose walk or read stopped.
   */
  public readonly folder: string;

  /**
   * The idle limit the walk or read ran out of, in milliseconds.
   */
  public readonly milliseconds: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param folder The folder whose walk or read stopped.
   * @param milliseconds The idle limit, in milliseconds.
   * @example
   * ```ts
   * import { FolderWalkStalledException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: FolderWalkStalledException = new FolderWalkStalledException("/work/project", 60000);
   * ```
   */
  public constructor(folder: string, milliseconds: number);
}

/**
 * Thrown when a folder's store holds a file the module can't read, or one of a format version it doesn't know. Its subclasses:
 * {@link CheckpointFileMissingException}, {@link IgnoreRulesMismatchException}, {@link JournalFieldMissingException}, {@link ScriptStepMissingException}, {@link StoreAnswersMismatchException}, {@link StoreFileUnreadableException}, {@link StoreObjectMissingException}, {@link StoreObjectNotABlobException}, {@link TreeLineMalformedException}, {@link UnexpectedStoreObjectException}, {@link UnknownEntryKindException}, {@link UnknownGitModeException}, {@link UnknownJournalRecordException}, {@link UnknownLinkKindException}, {@link UnsupportedStoreFormatException}.
 *
 * @example
 * ```ts
 * import { StoreException, UnknownEntryKindException } from "@noldova/checkpoints/runtime";
 *
 * console.log(new UnknownEntryKindException("Socket") instanceof StoreException);
 * ```
 */
export declare abstract class StoreException extends CheckpointsException {
  /**
   * Initializes the message and the cause for a subclass.
   *
   * @param message The exception's message.
   * @param options The failure that caused it, if any.
   * @example
   * ```ts
   * import { StoreException } from "@noldova/checkpoints/runtime";
   *
   * export class ProbeStoreException extends StoreException {
   *   public constructor() {
   *     super("The probe's store file can't be read.");
   *   }
   * }
   * ```
   */
  protected constructor(message: string, options?: ExceptionOptions);
}

/**
 * Thrown when a checkpoint's commit in the store holds no checkpoint.json.
 *
 * @example
 * ```ts
 * import { CheckpointFileMissingException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new CheckpointFileMissingException("4b825dc642cb6eb9a060e54bf8d69288fbee4904");
 * console.log(exception.message, exception.commit);
 * ```
 */
export declare class CheckpointFileMissingException extends StoreException {
  /**
   * The checkpoint's commit.
   */
  public readonly commit: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param commit The checkpoint's commit.
   * @example
   * ```ts
   * import { CheckpointFileMissingException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: CheckpointFileMissingException = new CheckpointFileMissingException("4b825dc642cb6eb9a060e54bf8d69288fbee4904");
   * ```
   */
  public constructor(commit: string);
}

/**
 * Thrown when a checkpoint.json holds ignore rules though its checkpoint didn't follow the ignore files, or none though it did.
 *
 * @example
 * ```ts
 * import { CaptureMode } from "@noldova/checkpoints.protocol";
 * import { IgnoreRulesMismatchException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new IgnoreRulesMismatchException(CaptureMode.EveryFile);
 * console.log(exception.message, exception.mode);
 * ```
 */
export declare class IgnoreRulesMismatchException extends StoreException {
  /**
   * The checkpoint's mode.
   */
  public readonly mode: CaptureMode;

  /**
   * Formats the exception's message from its facts.
   *
   * @param mode The checkpoint's mode.
   * @example
   * ```ts
   * import { CaptureMode } from "@noldova/checkpoints.protocol";
   * import { IgnoreRulesMismatchException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: IgnoreRulesMismatchException = new IgnoreRulesMismatchException(CaptureMode.EveryFile);
   * ```
   */
  public constructor(mode: CaptureMode);
}

/**
 * Thrown when a record of a restore's journal, or a step of its script, lacks a field its type needs.
 *
 * @example
 * ```ts
 * import { JournalFieldMissingException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new JournalFieldMissingException("JournalRecord", "path");
 * console.log(exception.message, exception.field, exception.model);
 * ```
 */
export declare class JournalFieldMissingException extends StoreException {
  /**
   * The field it lacks.
   */
  public readonly field: string;

  /**
   * The record or the step, such as `"JournalRecord"`.
   */
  public readonly model: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param model The record or the step.
   * @param field The field it lacks.
   * @example
   * ```ts
   * import { JournalFieldMissingException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: JournalFieldMissingException = new JournalFieldMissingException("JournalRecord", "path");
   * ```
   */
  public constructor(model: string, field: string);
}

/**
 * Thrown when a record of a restore's journal names a step its script doesn't hold.
 *
 * @example
 * ```ts
 * import { ScriptStepMissingException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new ScriptStepMissingException(3);
 * console.log(exception.message, exception.step);
 * ```
 */
export declare class ScriptStepMissingException extends StoreException {
  /**
   * The step's index.
   */
  public readonly step: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param step The step's index.
   * @example
   * ```ts
   * import { ScriptStepMissingException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: ScriptStepMissingException = new ScriptStepMissingException(3);
   * ```
   */
  public constructor(step: number);
}

/**
 * Thrown when the store gives more or fewer answers than the names the module asked it to read, so no answer can be matched to
 * its name; a compare, a read, a preview or a restore rejects with it.
 *
 * @example
 * ```ts
 * import { StoreAnswersMismatchException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new StoreAnswersMismatchException(2, 1);
 * console.log(exception.message, exception.asked, exception.answered);
 * ```
 */
export declare class StoreAnswersMismatchException extends StoreException {
  /**
   * How many answers the store gave.
   */
  public readonly answered: number;

  /**
   * How many names the module asked the store to read.
   */
  public readonly asked: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param asked How many names the module asked the store to read.
   * @param answered How many answers the store gave.
   * @example
   * ```ts
   * import { StoreAnswersMismatchException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: StoreAnswersMismatchException = new StoreAnswersMismatchException(2, 1);
   * ```
   */
  public constructor(asked: number, answered: number);
}

/**
 * Thrown when one of the store's files isn't JSON, or isn't one the module wrote; the cause says why.
 *
 * @example
 * ```ts
 * import { StoreFileUnreadableException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new StoreFileUnreadableException("index", new SyntaxError("Unexpected end of JSON input"));
 * console.log(exception.message, exception.file);
 * ```
 */
export declare class StoreFileUnreadableException extends StoreException {
  /**
   * The file's name, such as `"index"`.
   */
  public readonly file: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param file The file's name.
   * @param cause Why it can't be read.
   * @example
   * ```ts
   * import { StoreFileUnreadableException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: StoreFileUnreadableException = new StoreFileUnreadableException("index", new SyntaxError("Unexpected end of JSON input"));
   * ```
   */
  public constructor(file: string, cause: Error);
}

/**
 * Thrown when the store lacks the content of a file a restore stages, or of an ignore file a checkpoint followed, which a compare, a preview or a restore of that checkpoint reads.
 *
 * @example
 * ```ts
 * import { StoreObjectMissingException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new StoreObjectMissingException("4b825dc642cb6eb9a060e54bf8d69288fbee4904");
 * console.log(exception.message, exception.objectId);
 * ```
 */
export declare class StoreObjectMissingException extends StoreException {
  /**
   * The content's object id.
   */
  public readonly objectId: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param objectId The content's object id.
   * @example
   * ```ts
   * import { StoreObjectMissingException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: StoreObjectMissingException = new StoreObjectMissingException("4b825dc642cb6eb9a060e54bf8d69288fbee4904");
   * ```
   */
  public constructor(objectId: string);
}

/**
 * Thrown when the store gives what a restore stages, or an ignore file a checkpoint followed, as something other than a file's content, such as a tree.
 *
 * @example
 * ```ts
 * import { StoreObjectNotABlobException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new StoreObjectNotABlobException("4b825dc642cb6eb9a060e54bf8d69288fbee4904", "4b825dc642cb6eb9a060e54bf8d69288fbee4904 tree 0");
 * console.log(exception.message, exception.objectId, exception.header);
 * ```
 */
export declare class StoreObjectNotABlobException extends StoreException {
  /**
   * The header the store gave the object, such as `"<id> tree 0"`.
   */
  public readonly header: string;

  /**
   * The object id the restore asked for.
   */
  public readonly objectId: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param objectId The object id the restore asked for.
   * @param header The header the store gave the object.
   * @example
   * ```ts
   * import { StoreObjectNotABlobException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: StoreObjectNotABlobException = new StoreObjectNotABlobException("4b825dc642cb6eb9a060e54bf8d69288fbee4904", "4b825dc642cb6eb9a060e54bf8d69288fbee4904 tree 0");
   * ```
   */
  public constructor(objectId: string, header: string);
}

/**
 * Thrown when the store lists a line of a checkpoint's tree, as `diff-tree` gives it, without the line's mode or object id; a
 * compare, a read, a preview or a restore of that checkpoint rejects with it.
 *
 * @example
 * ```ts
 * import { TreeLineMalformedException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new TreeLineMalformedException(":000000 100644");
 * console.log(exception.message, exception.line);
 * ```
 */
export declare class TreeLineMalformedException extends StoreException {
  /**
   * The line as the store listed it.
   */
  public readonly line: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param line The line as the store listed it.
   * @example
   * ```ts
   * import { TreeLineMalformedException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: TreeLineMalformedException = new TreeLineMalformedException(":000000 100644");
   * ```
   */
  public constructor(line: string);
}

/**
 * Thrown when the store gives a file's content that no staged file asked for.
 *
 * @example
 * ```ts
 * import { UnexpectedStoreObjectException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new UnexpectedStoreObjectException("4b825dc642cb6eb9a060e54bf8d69288fbee4904 blob 5");
 * console.log(exception.message, exception.header);
 * ```
 */
export declare class UnexpectedStoreObjectException extends StoreException {
  /**
   * The header the store gave the content.
   */
  public readonly header: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param header The header the store gave the content.
   * @example
   * ```ts
   * import { UnexpectedStoreObjectException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: UnexpectedStoreObjectException = new UnexpectedStoreObjectException("4b825dc642cb6eb9a060e54bf8d69288fbee4904 blob 5");
   * ```
   */
  public constructor(header: string);
}

/**
 * Thrown when a store file names a kind of entry the module doesn't know.
 *
 * @example
 * ```ts
 * import { UnknownEntryKindException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new UnknownEntryKindException("Socket");
 * console.log(exception.message, exception.value);
 * ```
 */
export declare class UnknownEntryKindException extends StoreException {
  /**
   * The kind it names.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The kind it names.
   * @example
   * ```ts
   * import { UnknownEntryKindException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: UnknownEntryKindException = new UnknownEntryKindException("Socket");
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a checkpoint's tree gives a path a mode the module doesn't write.
 *
 * @example
 * ```ts
 * import { UnknownGitModeException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new UnknownGitModeException("160000");
 * console.log(exception.message, exception.mode);
 * ```
 */
export declare class UnknownGitModeException extends StoreException {
  /**
   * The mode, such as `"160000"`.
   */
  public readonly mode: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param mode The mode.
   * @example
   * ```ts
   * import { UnknownGitModeException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: UnknownGitModeException = new UnknownGitModeException("160000");
   * ```
   */
  public constructor(mode: string);
}

/**
 * Thrown when a restore's journal holds a record of a type the module doesn't know.
 *
 * @example
 * ```ts
 * import { UnknownJournalRecordException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new UnknownJournalRecordException("Paused");
 * console.log(exception.message, exception.type);
 * ```
 */
export declare class UnknownJournalRecordException extends StoreException {
  /**
   * The record's type.
   */
  public readonly type: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param type The record's type.
   * @example
   * ```ts
   * import { UnknownJournalRecordException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: UnknownJournalRecordException = new UnknownJournalRecordException("Paused");
   * ```
   */
  public constructor(type: string);
}

/**
 * Thrown when a store file names a kind of link the module doesn't know.
 *
 * @example
 * ```ts
 * import { UnknownLinkKindException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new UnknownLinkKindException("Junction");
 * console.log(exception.message, exception.value);
 * ```
 */
export declare class UnknownLinkKindException extends StoreException {
  /**
   * The kind it names.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The kind it names.
   * @example
   * ```ts
   * import { UnknownLinkKindException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: UnknownLinkKindException = new UnknownLinkKindException("Junction");
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a store file has a format version this version of the module doesn't read.
 *
 * @example
 * ```ts
 * import { UnsupportedStoreFormatException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new UnsupportedStoreFormatException("2");
 * console.log(exception.message, exception.version);
 * ```
 */
export declare class UnsupportedStoreFormatException extends StoreException {
  /**
   * The format version, as the file writes it.
   */
  public readonly version: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param version The format version.
   * @example
   * ```ts
   * import { UnsupportedStoreFormatException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: UnsupportedStoreFormatException = new UnsupportedStoreFormatException("2");
   * ```
   */
  public constructor(version: string);
}

/**
 * Thrown when the system takes no more of a file's content and reports no error, as on a full disk.
 *
 * @example
 * ```ts
 * import { WriteStoppedException } from "@noldova/checkpoints/runtime";
 *
 * const exception = new WriteStoppedException(3, 10);
 * console.log(exception.message, exception.written, exception.length);
 * ```
 */
export declare class WriteStoppedException extends CheckpointsException {
  /**
   * How many bytes of the one write that stopped were written. A file may be written in several writes, so it may hold more.
   */
  public readonly written: number;

  /**
   * How many bytes the one write that stopped was given, which may be only a part of the file.
   */
  public readonly length: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param written How many bytes of the one write that stopped were written.
   * @param length How many bytes that write was given.
   * @example
   * ```ts
   * import { WriteStoppedException } from "@noldova/checkpoints/runtime";
   *
   * export const failure: WriteStoppedException = new WriteStoppedException(3, 10);
   * ```
   */
  public constructor(written: number, length: number);
}

export { CheckpointsService } from "@noldova/checkpoints.protocol";

/**
 * The module's runtime part, which Noldova Desktop loads from `@noldova/checkpoints/runtime`.
 *
 * @example
 * ```ts
 * import { RuntimePart } from "@noldova/checkpoints/runtime";
 * import type { IRuntimePart } from "@noldova/desktop.runtime";
 *
 * export const part: IRuntimePart = new RuntimePart();
 * ```
 */
export declare class RuntimePart implements IRuntimePart {
  /**
   * Makes a part that holds nothing until it is activated.
   *
   * @example
   * ```ts
   * import { RuntimePart } from "@noldova/checkpoints/runtime";
   *
   * export const part: RuntimePart = new RuntimePart();
   * ```
   */
  public constructor();

  /**
   * Finds the Git build for the running system, declares `checkpoints.restored`, `checkpoints.restoreHeldUp`,
   * `checkpoints.filesNotPutBack`, `checkpoints.capturePaused` and `checkpoints.captureResumed`, publishes the checkpoints service, registers `checkpoints.capture`,
   * `checkpoints.list`, `checkpoints.compare`, `checkpoints.read`, `checkpoints.previewRestore`, `checkpoints.restore`,
   * `checkpoints.storage`, `checkpoints.deleteFolder` and `checkpoints.deleteStorage`, then starts removing in the background what a delete left moved aside, and
   * starts the build's Git once with `--version` in the background, so the first capture doesn't wait for the system's check of a
   * newly written program. A failure to publish or register starts nothing in the background.
   *
   * @param context The part's context.
   * @returns A promise that resolves once the part is active.
   * @throws {ModuleActivationException} Rejects, before the part declares or registers anything, when the Git build for the running
   *   system isn't installed, with a {@link GitMissingException} as its cause, or when its manifest can't be read, with a
   *   {@link GitManifestInvalidException} as its cause; its message, which names no path, is what the person sees.
   * @example
   * ```ts
   * import { RuntimePart } from "@noldova/checkpoints/runtime";
   * import type { IRuntimePartContext } from "@noldova/desktop.runtime";
   *
   * export async function startAsync(context: IRuntimePartContext): Promise<RuntimePart> {
   *   const part = new RuntimePart();
   *   await part.activateAsync(context);
   *   return part;
   * }
   * ```
   */
  public activateAsync(context: IRuntimePartContext): Promise<void>;

  /**
   * Deactivates the part, once the service's requests, the stores' housekeeping, and the removal and Git's start begun at activation
   * have stopped: every request's signal aborts, so one still waiting never runs, one running stops at its next safe point, and one
   * that comes to the service later is refused, the removal stops before its next store, and Git's start is stopped; the service
   * keeps nothing else open between requests. A part never activated has nothing to stop.
   *
   * @returns A promise that resolves once everything the part started has stopped.
   * @example
   * ```ts
   * import type { RuntimePart } from "@noldova/checkpoints/runtime";
   *
   * export async function stopAsync(part: RuntimePart): Promise<void> {
   *   await part.deactivateAsync();
   * }
   * ```
   */
  public deactivateAsync(): Promise<void>;
}
