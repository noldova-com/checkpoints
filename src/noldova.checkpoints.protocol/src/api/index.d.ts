/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Exception, type ExceptionOptions } from "@noldova/context.exceptions";
import type { JsonObject } from "@noldova/context.json";

/**
 * The base of the checkpoints protocol's exceptions, thrown when a model is built from values it refuses; JSON that isn't a model's wire
 * form fails with `JsonException` from `@noldova/context.json` instead. Its subclasses: {@link CaptureCheckpointMismatchException}, {@link
 * CaptureSpaceMismatchException}, {@link ChangeSidesMismatchException}, {@link CompareChangesMismatchException}, {@link
 * ContentTooLongException}, {@link InvalidBase64Exception}, {@link InvalidCheckpointIdException}, {@link InvalidDateException}, {@link
 * InvalidFolderPathException}, {@link InvalidIdentityException}, {@link InvalidPlanStateException}, {@link InvalidReadLimitException},
 * {@link InvalidRelativePathException}, {@link InvalidSizeException}, {@link InvalidTimeException}, {@link LabelTooLongException}, {@link
 * PreviewPlanMismatchException}, {@link ReadCutMismatchException}, {@link ReadOutcomeMismatchException}, {@link
 * RestoreCheckpointsMismatchException}, {@link SideSizeMismatchException}, {@link StepSidesMismatchException}, {@link
 * UnknownCaptureModeException}, {@link UnknownCaptureOutcomeException}, {@link UnknownChangeStatusException}, {@link
 * UnknownCompareMethodException}, {@link UnknownCompareOutcomeException}, {@link UnknownDeleteFolderOutcomeException}, {@link UnknownKeepReasonException}, {@link
 * UnknownPathKindException}, {@link UnknownPreviewOutcomeException}, {@link UnknownReadOutcomeException}, {@link
 * UnknownRestoreActionException}, {@link UnknownRestoreOutcomeException}, {@link UnknownUnreadReasonException}, {@link
 * UnreadCodeMismatchException}, {@link UnreadReasonMismatchException}.
 *
 * @example
 * ```ts
 * import { FolderReference, ProtocolException } from "@noldova/checkpoints.protocol";
 *
 * try {
 *   new FolderReference("project 1", "/work/project");
 * }
 * catch (error) {
 *   console.log(error instanceof ProtocolException);
 * }
 * ```
 */
export declare abstract class ProtocolException extends Exception {
  /**
   * Initializes the message and the cause for a subclass.
   *
   * @param message The exception's message.
   * @param options The failure that caused it, if any.
   */
  protected constructor(message: string, options?: ExceptionOptions);
}

/**
 * Thrown when a capture result holds a checkpoint other than exactly when its outcome is Captured.
 */
export declare class CaptureCheckpointMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: CaptureOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { CaptureCheckpointMismatchException, CaptureOutcome } from "@noldova/checkpoints.protocol";
   *
   * const exception = new CaptureCheckpointMismatchException(CaptureOutcome.FolderMissing);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: CaptureOutcome);
}

/**
 * Thrown when a capture result holds the content size and its limit other than exactly when its outcome is TooLarge.
 */
export declare class CaptureContentMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: CaptureOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { CaptureContentMismatchException, CaptureOutcome } from "@noldova/checkpoints.protocol";
   *
   * const exception = new CaptureContentMismatchException(CaptureOutcome.Captured);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: CaptureOutcome);
}

/**
 * Thrown when a capture result holds the space free and the space needed other than exactly when its outcome is LowDiskSpace.
 */
export declare class CaptureSpaceMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: CaptureOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { CaptureOutcome, CaptureSpaceMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new CaptureSpaceMismatchException(CaptureOutcome.Captured);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: CaptureOutcome);
}

/**
 * Thrown when a change's sides don't fit its status.
 */
export declare class ChangeSidesMismatchException extends ProtocolException {
  /**
   * The status the change was given.
   */
  public readonly status: ChangeStatus;

  /**
   * Formats the exception's message from its facts.
   *
   * @param status The status the change was given.
   * @example
   * ```ts
   * import { ChangeSidesMismatchException, ChangeStatus } from "@noldova/checkpoints.protocol";
   *
   * const exception = new ChangeSidesMismatchException(ChangeStatus.Added);
   * console.log(exception.message, exception.status);
   * ```
   */
  public constructor(status: ChangeStatus);
}

/**
 * Thrown when a compare result holds changes though its outcome isn't Compared.
 */
export declare class CompareChangesMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: CompareOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { CompareChangesMismatchException, CompareOutcome } from "@noldova/checkpoints.protocol";
   *
   * const exception = new CompareChangesMismatchException(CompareOutcome.FolderMissing);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: CompareOutcome);
}

/**
 * Thrown when a restore plan names an earlier path that none of its steps writes, or names one twice.
 */
export declare class EarlierPathsMismatchException extends ProtocolException {
  /**
   * The earlier path the plan refused.
   */
  public readonly path: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param path The earlier path the plan refused.
   * @example
   * ```ts
   * import { EarlierPathsMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new EarlierPathsMismatchException("src/a.txt");
   * console.log(exception.message, exception.path);
   * ```
   */
  public constructor(path: string);
}

/**
 * Thrown when a read result's content is longer than its size.
 */
export declare class ContentTooLongException extends ProtocolException {
  /**
   * The content's length, in bytes.
   */
  public readonly length: number;

  /**
   * The size the result was given, in bytes.
   */
  public readonly size: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param length The content's length, in bytes.
   * @param size The size the result was given, in bytes.
   * @example
   * ```ts
   * import { ContentTooLongException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new ContentTooLongException(3, 2);
   * console.log(exception.message, exception.length, exception.size);
   * ```
   */
  public constructor(length: number, size: number);
}

/**
 * Thrown when a read result's wire content isn't padded base64 text.
 */
export declare class InvalidBase64Exception extends ProtocolException {
  /**
   * Formats the exception's message.
   * @example
   * ```ts
   * import { InvalidBase64Exception } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidBase64Exception();
   * console.log(exception.message);
   * ```
   */
  public constructor();
}

/**
 * Thrown when a checkpoint's id isn't a lowercase UUID of version 7.
 */
export declare class InvalidCheckpointIdException extends ProtocolException {
  /**
   * The id refused.
   */
  public readonly id: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param id The id refused.
   * @example
   * ```ts
   * import { InvalidCheckpointIdException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidCheckpointIdException("a");
   * console.log(exception.message, exception.id);
   * ```
   */
  public constructor(id: string);
}

/**
 * Thrown when a checkpoint's time is a date that isn't valid, which it couldn't write.
 */
export declare class InvalidDateException extends ProtocolException {
  /**
   * Formats the exception's message.
   * @example
   * ```ts
   * import { InvalidDateException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidDateException();
   * console.log(exception.message);
   * ```
   */
  public constructor();
}

/**
 * Thrown when a folder's path isn't absolute.
 */
export declare class InvalidFolderPathException extends ProtocolException {
  /**
   * The path refused.
   */
  public readonly path: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param path The path refused.
   * @example
   * ```ts
   * import { InvalidFolderPathException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidFolderPathException("project");
   * console.log(exception.message, exception.path);
   * ```
   */
  public constructor(path: string);
}

/**
 * Thrown when a folder's identity isn't 1 to 64 lower-case letters, digits or hyphens.
 */
export declare class InvalidIdentityException extends ProtocolException {
  /**
   * The identity refused.
   */
  public readonly identity: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param identity The identity refused.
   * @example
   * ```ts
   * import { InvalidIdentityException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidIdentityException("project 1");
   * console.log(exception.message, exception.identity);
   * ```
   */
  public constructor(identity: string);
}

/**
 * Thrown when a plan's state isn't a lowercase SHA-256 in hexadecimal.
 */
export declare class InvalidPlanStateException extends ProtocolException {
  /**
   * The state refused.
   */
  public readonly state: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param state The state refused.
   * @example
   * ```ts
   * import { InvalidPlanStateException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidPlanStateException("x");
   * console.log(exception.message, exception.state);
   * ```
   */
  public constructor(state: string);
}

/**
 * Thrown when a read's limit isn't a whole number of bytes from 1 to 16 MiB.
 */
export declare class InvalidReadLimitException extends ProtocolException {
  /**
   * The limit refused.
   */
  public readonly limit: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param limit The limit refused.
   * @example
   * ```ts
   * import { InvalidReadLimitException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidReadLimitException(0);
   * console.log(exception.message, exception.limit);
   * ```
   */
  public constructor(limit: number);
}

/**
 * Thrown when a path inside a folder has an empty name, `.` or `..`, or, in a restore's scope, a `\`.
 */
export declare class InvalidRelativePathException extends ProtocolException {
  /**
   * The path refused.
   */
  public readonly path: string;

  /**
   * Formats the exception's message from its facts: one for a path that breaks only the `\` rule, which names that rule, and one
   * for a path that breaks the rules of its names.
   *
   * @param path The path refused.
   * @example
   * ```ts
   * import { InvalidRelativePathException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidRelativePathException("a//b");
   * console.log(exception.message, exception.path);
   * ```
   */
  public constructor(path: string);
}

/**
 * Thrown when a size isn't a whole number of bytes, 0 or more.
 */
export declare class InvalidSizeException extends ProtocolException {
  /**
   * The size refused.
   */
  public readonly size: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param size The size refused.
   * @example
   * ```ts
   * import { InvalidSizeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidSizeException(-1);
   * console.log(exception.message, exception.size);
   * ```
   */
  public constructor(size: number);
}

/**
 * Thrown when a checkpoint's wire time isn't a time in UTC with milliseconds.
 */
export declare class InvalidTimeException extends ProtocolException {
  /**
   * The time's text refused.
   */
  public readonly time: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param time The time's text refused.
   * @example
   * ```ts
   * import { InvalidTimeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new InvalidTimeException("2026-10-18T12:00:00Z");
   * console.log(exception.message, exception.time);
   * ```
   */
  public constructor(time: string);
}

/**
 * Thrown when a label is longer than 1,024 characters.
 */
export declare class LabelTooLongException extends ProtocolException {
  /**
   * The label's length, in characters.
   */
  public readonly length: number;

  /**
   * Formats the exception's message from its facts.
   *
   * @param length The label's length, in characters.
   * @example
   * ```ts
   * import { LabelTooLongException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new LabelTooLongException(1_025);
   * console.log(exception.message, exception.length);
   * ```
   */
  public constructor(length: number);
}

/**
 * Thrown when a preview result holds a plan other than exactly when its outcome is Planned.
 */
export declare class PreviewPlanMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: PreviewOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { PreviewOutcome, PreviewPlanMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new PreviewPlanMismatchException(PreviewOutcome.HeldUp);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: PreviewOutcome);
}

/**
 * Thrown when a read result's wire form says it is cut other than exactly when its content is shorter than its size.
 */
export declare class ReadCutMismatchException extends ProtocolException {
  /**
   * Whether the wire form says the content is cut.
   */
  public readonly isCut: boolean;

  /**
   * Formats the exception's message from its facts.
   *
   * @param isCut Whether the wire form says the content is cut.
   * @example
   * ```ts
   * import { ReadCutMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new ReadCutMismatchException(true);
   * console.log(exception.message, exception.isCut);
   * ```
   */
  public constructor(isCut: boolean);
}

/**
 * Thrown when a read result holds content or a size though its outcome isn't Read.
 */
export declare class ReadOutcomeMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: ReadOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { ReadOutcome, ReadOutcomeMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new ReadOutcomeMismatchException(ReadOutcome.PathMissing);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: ReadOutcome);
}

/**
 * Thrown when a restore result holds the checkpoint before or a recovered one against its outcome.
 */
export declare class RestoreCheckpointsMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: RestoreOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { RestoreCheckpointsMismatchException, RestoreOutcome } from "@noldova/checkpoints.protocol";
   *
   * const exception = new RestoreCheckpointsMismatchException(RestoreOutcome.MovedOn);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: RestoreOutcome);
}

/**
 * Thrown when a restore result holds the content size and its limit other than exactly when its outcome is TooLarge.
 */
export declare class RestoreContentMismatchException extends ProtocolException {
  /**
   * The outcome the result was given.
   */
  public readonly outcome: RestoreOutcome;

  /**
   * Formats the exception's message from its facts.
   *
   * @param outcome The outcome the result was given.
   * @example
   * ```ts
   * import { RestoreContentMismatchException, RestoreOutcome } from "@noldova/checkpoints.protocol";
   *
   * const exception = new RestoreContentMismatchException(RestoreOutcome.MovedOn);
   * console.log(exception.message, exception.outcome);
   * ```
   */
  public constructor(outcome: RestoreOutcome);
}

/**
 * Thrown when a side has a size other than exactly when it isn't a folder, or is a folder taken as text.
 */
export declare class SideSizeMismatchException extends ProtocolException {
  /**
   * The kind the side was given.
   */
  public readonly kind: PathKind;

  /**
   * Formats the exception's message from its facts.
   *
   * @param kind The kind the side was given.
   * @example
   * ```ts
   * import { PathKind, SideSizeMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new SideSizeMismatchException(PathKind.Folder);
   * console.log(exception.message, exception.kind);
   * ```
   */
  public constructor(kind: PathKind);
}

/**
 * Thrown when a restore step's sides don't fit its action.
 */
export declare class StepSidesMismatchException extends ProtocolException {
  /**
   * The action the step was given.
   */
  public readonly action: RestoreAction;

  /**
   * Formats the exception's message from its facts.
   *
   * @param action The action the step was given.
   * @example
   * ```ts
   * import { RestoreAction, StepSidesMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new StepSidesMismatchException(RestoreAction.Write);
   * console.log(exception.message, exception.action);
   * ```
   */
  public constructor(action: RestoreAction);
}

/**
 * Thrown when a wire value names no capture mode.
 */
export declare class UnknownCaptureModeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownCaptureModeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownCaptureModeException("everyFile");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no capture outcome.
 */
export declare class UnknownCaptureOutcomeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownCaptureOutcomeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownCaptureOutcomeException("Paused");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no change status.
 */
export declare class UnknownChangeStatusException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownChangeStatusException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownChangeStatusException("Renamed");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no compare method.
 */
export declare class UnknownCompareMethodException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownCompareMethodException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownCompareMethodException("Guess");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no compare outcome.
 */
export declare class UnknownCompareOutcomeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownCompareOutcomeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownCompareOutcomeException("Paused");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no delete outcome.
 */
export declare class UnknownDeleteFolderOutcomeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownDeleteFolderOutcomeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownDeleteFolderOutcomeException("Missing");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no outcome of finishing a restore.
 */
export declare class UnknownFinishRestoreOutcomeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownFinishRestoreOutcomeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownFinishRestoreOutcomeException("Missing");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no reason a restore keeps a path.
 */
export declare class UnknownKeepReasonException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownKeepReasonException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownKeepReasonException("Locked");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no kind of path.
 */
export declare class UnknownPathKindException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownPathKindException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownPathKindException("Socket");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no preview outcome.
 */
export declare class UnknownPreviewOutcomeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownPreviewOutcomeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownPreviewOutcomeException("Compared");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no read outcome.
 */
export declare class UnknownReadOutcomeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownReadOutcomeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownReadOutcomeException("Cut");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no restore action.
 */
export declare class UnknownRestoreActionException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownRestoreActionException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownRestoreActionException("Move");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no restore outcome.
 */
export declare class UnknownRestoreOutcomeException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownRestoreOutcomeException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownRestoreOutcomeException("Planned");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a wire value names no reason for a path that couldn't be read.
 */
export declare class UnknownUnreadReasonException extends ProtocolException {
  /**
   * The wire value, as text.
   */
  public readonly value: string;

  /**
   * Formats the exception's message from its facts.
   *
   * @param value The wire value, as text.
   * @example
   * ```ts
   * import { UnknownUnreadReasonException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnknownUnreadReasonException("Locked");
   * console.log(exception.message, exception.value);
   * ```
   */
  public constructor(value: string);
}

/**
 * Thrown when a path that couldn't be read has an error code other than exactly when its reason is Unreadable.
 */
export declare class UnreadCodeMismatchException extends ProtocolException {
  /**
   * The reason the path was given.
   */
  public readonly reason: UnreadReason;

  /**
   * Formats the exception's message from its facts.
   *
   * @param reason The reason the path was given.
   * @example
   * ```ts
   * import { UnreadCodeMismatchException, UnreadReason } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnreadCodeMismatchException(UnreadReason.Denied);
   * console.log(exception.message, exception.reason);
   * ```
   */
  public constructor(reason: UnreadReason);
}

/**
 * Thrown when a change has a reason it couldn't be read other than exactly when its status is Unknown.
 */
export declare class UnreadReasonMismatchException extends ProtocolException {
  /**
   * The status the change was given.
   */
  public readonly status: ChangeStatus;

  /**
   * Formats the exception's message from its facts.
   *
   * @param status The status the change was given.
   * @example
   * ```ts
   * import { ChangeStatus, UnreadReasonMismatchException } from "@noldova/checkpoints.protocol";
   *
   * const exception = new UnreadReasonMismatchException(ChangeStatus.Modified);
   * console.log(exception.message, exception.status);
   * ```
   */
  public constructor(status: ChangeStatus);
}

/**
 * Which files a checkpoint keeps.
 */
export declare class CaptureMode {
  /**
   * Every file, link and folder but each `.git`.
   */
  public static readonly EveryFile: CaptureMode;

  /**
   * Every file, link and folder that the folder's `.gitignore` files don't ignore, matched as Git matches them, and never a `.git`.
   */
  public static readonly IgnoreFiles: CaptureMode;

  /**
   * The mode's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads a mode from its wire value.
   *
   * @param value The wire value.
   * @returns The mode.
   * @throws {ProtocolException} Thrown synchronously when the value names no mode.
   * @example
   * ```ts
   * import { CaptureMode } from "@noldova/checkpoints.protocol";
   *
   * console.log(CaptureMode.fromJson("EveryFile") === CaptureMode.EveryFile);
   * ```
   */
  public static fromJson(value: unknown): CaptureMode;

  /**
   * @returns The mode's wire value.
   * @example
   * ```ts
   * import { CaptureMode } from "@noldova/checkpoints.protocol";
   *
   * console.log(CaptureMode.IgnoreFiles.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * Whether a capture took a checkpoint, and why not when it didn't.
 */
export declare class CaptureOutcome {
  /**
   * The capture took a checkpoint.
   */
  public static readonly Captured: CaptureOutcome;

  /**
   * The folder's path is missing, or the folder was deleted or renamed while it was walked, so no checkpoint was taken; a missing folder is never captured as empty.
   */
  public static readonly FolderMissing: CaptureOutcome;

  /**
   * The capture failed, and the module's Git didn't start when the module tried it again right after, so no checkpoint was taken; the log
   * says why. It may not run on this system, such as a Linux older than it needs, or its program may be damaged, missing or blocked. The
   * next capture tries it again.
   */
  public static readonly GitUnavailable: CaptureOutcome;

  /**
   * A restore of the folder is running, or was interrupted and couldn't be rolled back, or the module couldn't find out whether one
   * holds the folder, for example after a disk error, so no checkpoint was taken.
   */
  public static readonly HeldUp: CaptureOutcome;

  /**
   * The folder is the person's home folder or a folder above it, such as the file system's root, so no checkpoint was taken and the
   * folder was neither walked nor watched; an app shows it as checkpoints not covering the home folder itself.
   */
  public static readonly HomeFolder: CaptureOutcome;

  /**
   * The store's volume lacks the space the checkpoint needs, 2 GiB beyond what it adds, before or while its content is written, so no
   * checkpoint was taken; the result says the space free and the space needed.
   */
  public static readonly LowDiskSpace: CaptureOutcome;

  /**
   * The new and changed content the checkpoint would write is over 1 GiB, so no checkpoint was taken; the result says the content's size
   * and the limit. Nothing was written.
   */
  public static readonly TooLarge: CaptureOutcome;

  /**
   * Whether the capture took a checkpoint.
   */
  public readonly isCaptured: boolean;

  /**
   * The outcome's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an outcome from its wire value.
   *
   * @param value The wire value.
   * @returns The outcome.
   * @throws {ProtocolException} Thrown synchronously when the value names no outcome.
   * @example
   * ```ts
   * import { CaptureOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(CaptureOutcome.fromJson("Captured") === CaptureOutcome.Captured);
   * ```
   */
  public static fromJson(value: unknown): CaptureOutcome;

  /**
   * @returns The outcome's wire value.
   * @example
   * ```ts
   * import { CaptureOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(CaptureOutcome.LowDiskSpace.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * Why a checkpoint keeps no content for a path.
 */
export declare class UnreadReason {
  /**
   * The file kept changing while it was read, three times in all.
   */
  public static readonly Changing: UnreadReason;

  /**
   * The system wouldn't let the module read the path, or the file is one of the app's own databases, which the module never opens.
   */
  public static readonly Denied: UnreadReason;

  /**
   * The name isn't valid Unicode, so the API can't name it; the path is shown with replacement characters.
   */
  public static readonly InvalidName: UnreadReason;

  /**
   * The file is over 10 MiB, more than a checkpoint keeps, so its content isn't read or kept; a restore leaves it as it is.
   */
  public static readonly TooLarge: UnreadReason;

  /**
   * The system gave an error reading the path that is about this one path only, such as a name too long for it, a network share that timed out,
   * or a cloud file that isn't on the computer; {@link UnreadPath.code} holds the error's code.
   */
  public static readonly Unreadable: UnreadReason;

  /**
   * The reason's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads a reason from its wire value.
   *
   * @param value The wire value.
   * @returns The reason.
   * @throws {ProtocolException} Thrown synchronously when the value names no reason.
   * @example
   * ```ts
   * import { UnreadReason } from "@noldova/checkpoints.protocol";
   *
   * console.log(UnreadReason.fromJson("Denied") === UnreadReason.Denied);
   * ```
   */
  public static fromJson(value: unknown): UnreadReason;

  /**
   * @returns The reason's wire value.
   * @example
   * ```ts
   * import { UnreadReason } from "@noldova/checkpoints.protocol";
   *
   * console.log(UnreadReason.Unreadable.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * A path a checkpoint keeps no content for, and why; a restore of the checkpoint leaves the path as it is.
 */
export declare class UnreadPath {
  /**
   * The path, relative to the folder, with `/` between names.
   */
  public readonly path: string;

  /**
   * Why the checkpoint keeps no content for it.
   */
  public readonly reason: UnreadReason;

  /**
   * The system's error code, such as `ENAMETOOLONG`, when the reason is {@link UnreadReason.Unreadable}; otherwise `null`. The wire form
   * always holds the code, as `null` when there is none, and a wire form without it is refused.
   */
  public readonly code: string | null;

  /**
   * @param path The path, relative to the folder, with `/` between names.
   * @param reason Why the checkpoint keeps no content for it.
   * @param code The system's error code when the reason is {@link UnreadReason.Unreadable}; otherwise `null`.
   * @throws {ProtocolException} Thrown synchronously when the path has an empty name, `.` or `..`, or it has a code other than exactly when
   * its reason is {@link UnreadReason.Unreadable}.
   * @example
   * ```ts
   * import { UnreadPath, UnreadReason } from "@noldova/checkpoints.protocol";
   *
   * const path = new UnreadPath("docs/report.pdf", UnreadReason.Unreadable, "ETIMEDOUT");
   * console.log(path.code);
   * ```
   */
  public constructor(path: string, reason: UnreadReason, code: string | null);

  /**
   * Reads a path from its wire form.
   *
   * @param value The wire form.
   * @returns The path.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a path: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { UnreadPath } from "@noldova/checkpoints.protocol";
   *
   * const path = UnreadPath.fromJson({ path: "src/main.ts", reason: "Denied", code: null });
   * console.log(path.reason.value);
   * ```
   */
  public static fromJson(value: unknown): UnreadPath;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { UnreadPath, UnreadReason } from "@noldova/checkpoints.protocol";
   *
   * const path = new UnreadPath("docs/report.pdf", UnreadReason.Unreadable, "ETIMEDOUT");
   * console.log(JSON.stringify(path.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A checkpoint: a folder's files as they were when it was taken.
 */
export declare class Checkpoint {
  /**
   * The checkpoint's id, a UUID of version 7, so that ids sort by the time they were taken.
   */
  public readonly id: string;

  /**
   * The label the app attached, of up to 1,024 characters, or `null`.
   */
  public readonly label: string | null;

  /**
   * Which files the checkpoint keeps.
   */
  public readonly mode: CaptureMode;

  /**
   * When the capture started.
   */
  public readonly time: Date;

  /**
   * The paths the checkpoint keeps no content for, with why.
   */
  public readonly unreadPaths: readonly UnreadPath[];

  /**
   * @param id The checkpoint's id, a UUID of version 7.
   * @param time When the capture started.
   * @param mode Which files the checkpoint keeps.
   * @param label The label the app attached, or `null`.
   * @param unreadPaths The paths the checkpoint keeps no content for.
   * @throws {ProtocolException} Thrown synchronously when the id isn't a UUID of version 7, the time isn't a valid date, or the label is
   * longer than 1,024 characters.
   * @example
   * ```ts
   * import { CaptureMode, Checkpoint } from "@noldova/checkpoints.protocol";
   *
   * const checkpoint = new Checkpoint("01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f", new Date(), CaptureMode.EveryFile, "Turn 3", []);
   * console.log(checkpoint.toJson());
   * ```
   */
  public constructor(id: string, time: Date, mode: CaptureMode, label: string | null, unreadPaths: readonly UnreadPath[]);

  /**
   * Reads a checkpoint from its wire form, whose time is an ISO 8601 text in UTC.
   *
   * @param value The wire form.
   * @returns The checkpoint.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a checkpoint: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { Checkpoint } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const checkpoint = Checkpoint.fromJson({ id: id, time: "2026-10-18T12:00:00.000Z", mode: "EveryFile", label: "Turn 3", unreadPaths: [] });
   * console.log(checkpoint.time.toISOString());
   * ```
   */
  public static fromJson(value: unknown): Checkpoint;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CaptureMode, Checkpoint } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const checkpoint = new Checkpoint(id, new Date("2026-10-18T12:00:00.000Z"), CaptureMode.EveryFile, null, []);
   * console.log(JSON.stringify(checkpoint.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A folder as the app names it: the identity its checkpoints are kept under, so a moved folder keeps them, and where it is now.
 */
export declare class FolderReference {
  /**
   * The identity the app owns, 1 to 64 lower-case letters, digits and `-`, such as a project's id.
   */
  public readonly identity: string;

  /**
   * The folder's absolute path on this device now.
   */
  public readonly path: string;

  /**
   * @param identity The identity the app owns.
   * @param path The folder's absolute path on this device now.
   * @throws {ProtocolException} Thrown synchronously when the identity isn't 1 to 64 lower-case letters, digits and `-`, or the path isn't absolute.
   * @example
   * ```ts
   * import { FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * console.log(folder.identity);
   * ```
   */
  public constructor(identity: string, path: string);

  /**
   * Reads a folder from its wire form.
   *
   * @param value The wire form.
   * @returns The folder.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a folder: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const folder = FolderReference.fromJson({ identity: "project-1", path: "/work/project" });
   * console.log(folder.path);
   * ```
   */
  public static fromJson(value: unknown): FolderReference;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * console.log(JSON.stringify(folder.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The request of `checkpoints.capture`: take a checkpoint of a folder.
 */
export declare class CaptureRequest {
  /**
   * The method's name, `"checkpoints.capture"`.
   */
  public static readonly method: string;

  /**
   * The time the checkpoint stands for, such as when an agent's turn started, or `null` for the folder as the capture reads it. A file
   * whose modification or change time is at or after it, less 2 seconds for file systems that keep times to 2 seconds, isn't read, nor is
   * one gone, rewritten or retargeted by the time it's read, nor one gone from a folder changed at or after it, nor one replaced by such a
   * folder: the checkpoint keeps the earlier checkpoint's copy,
   * or leaves the file out when that has none. So a capture taken beside the turn, which finishes after the turn changed files, keeps
   * the folder as the turn began, but for a file changed both since the earlier checkpoint and as the turn began, which it keeps as the
   * earlier checkpoint had it. A file over 10 MiB when it's read is left out, also when the earlier checkpoint has a smaller copy.
   */
  public readonly asOf: Date | null;

  /**
   * The folder to take a checkpoint of.
   */
  public readonly folder: FolderReference;

  /**
   * The label to attach, or `null`.
   */
  public readonly label: string | null;

  /**
   * The paths the capture is limited to, relative to the folder with "/" between names, or `null` for the whole folder. Each must equal the
   * module's own path for it exactly, letter case and Unicode normalisation included; one holding "\" is refused on every system. The
   * checkpoint holds each path, and everything at or under one that is a folder, as the capture reads it, an absent path as absent, and
   * every other path as the newest checkpoint held it, but for a file or link that became a folder in which the capture kept something,
   * which it drops; the content limit and the free space count only what the capture reads. A preview or restore of the checkpoint changes
   * only those paths. The wire form holds the paths, as `null` for the whole folder, and a wire form without them reads as `null`.
   */
  public readonly paths: readonly string[] | null;

  /**
   * @param folder The folder to take a checkpoint of.
   * @param label The label to attach, of up to 1,024 characters, or `null`.
   * @param asOf The time the checkpoint stands for, or `null`, the default, for the folder as the capture reads it; the request keeps a
   * copy.
   * @param paths The paths the capture is limited to, or `null`, the default, for the whole folder; the request keeps a copy.
   * @throws {ProtocolException} Thrown synchronously when the label is longer than 1,024 characters, the time is no date, or a path has
   * an empty name, "." or "..", or holds "\" on any system.
   * @example
   * ```ts
   * import { CaptureRequest, FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const request = new CaptureRequest(new FolderReference("project-1", "/work/project"), "Turn 3");
   * console.log(CaptureRequest.method, request.toJson());
   * ```
   */
  public constructor(folder: FolderReference, label: string | null, asOf?: Date | null, paths?: readonly string[] | null);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { CaptureRequest } from "@noldova/checkpoints.protocol";
   *
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = CaptureRequest.fromJson({ folder: folderJson, label: null, asOf: "2026-11-19T03:30:00.000Z" });
   * console.log(request.label);
   * ```
   */
  public static fromJson(value: unknown): CaptureRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CaptureRequest, FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new CaptureRequest(folder, "Turn 3");
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a capture did: the checkpoint it took, or why it took none, with the space free and the space needed when it took none for want
 * of space, and the content's size and its limit when it took none for having too much to write.
 */
export declare class CaptureResult {
  /**
   * The checkpoint taken, or `null` when none was.
   */
  public readonly checkpoint: Checkpoint | null;

  /**
   * The most new and changed content a checkpoint writes, 1 GiB, when the outcome is `TooLarge`, or `null`.
   */
  public readonly contentLimit: number | null;

  /**
   * The bytes of new and changed content the checkpoint would have written, as far as they were counted, when the outcome is `TooLarge`, or `null`.
   * The count ends once it is over the limit, so there may be more.
   */
  public readonly contentSize: number | null;

  /**
   * Whether the capture took a checkpoint.
   */
  public readonly outcome: CaptureOutcome;

  /**
   * The bytes free on the store's volume for the module, when the outcome is `LowDiskSpace`, or `null`.
   */
  public readonly spaceFree: number | null;

  /**
   * The bytes the checkpoint needed free, when the outcome is `LowDiskSpace`, or `null`.
   */
  public readonly spaceNeeded: number | null;

  /**
   * @param outcome Whether the capture took a checkpoint.
   * @param checkpoint The checkpoint taken, or `null` when none was.
   * @param spaceFree The bytes free, when the outcome is `LowDiskSpace`, or `null`.
   * @param spaceNeeded The bytes needed, when the outcome is `LowDiskSpace`, or `null`.
   * @param contentSize The bytes of content to write, when the outcome is `TooLarge`, or `null`, the default.
   * @param contentLimit The content limit in bytes, when the outcome is `TooLarge`, or `null`, the default.
   * @throws {ProtocolException} Thrown synchronously when the outcome and the checkpoint, the space or the content disagree, or a size
   * isn't a whole number of bytes.
   * @example
   * ```ts
   * import { CaptureOutcome, CaptureResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new CaptureResult(CaptureOutcome.LowDiskSpace, null, 1_073_741_824, 3_221_225_472);
   * console.log(result.spaceNeeded);
   * ```
   */
  public constructor(
    outcome: CaptureOutcome, checkpoint: Checkpoint | null, spaceFree: number | null, spaceNeeded: number | null, contentSize?: number | null,
    contentLimit?: number | null);

  /**
   * Reads a result from its wire form.
   *
   * @param value The wire form.
   * @returns The result.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a result: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { CaptureResult } from "@noldova/checkpoints.protocol";
   *
   * const result = CaptureResult.fromJson({
   *   outcome: "FolderMissing", checkpoint: null, spaceFree: null, spaceNeeded: null, contentSize: null, contentLimit: null
   * });
   * console.log(result.outcome.isCaptured);
   * ```
   */
  public static fromJson(value: unknown): CaptureResult;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CaptureOutcome, CaptureResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new CaptureResult(CaptureOutcome.LowDiskSpace, null, 1_073_741_824, 3_221_225_472);
   * console.log(JSON.stringify(result.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The request of `checkpoints.list`: a folder's checkpoints.
 */
export declare class ListRequest {
  /**
   * The method's name, `"checkpoints.list"`.
   */
  public static readonly method: string;

  /**
   * The folder whose checkpoints to list.
   */
  public readonly folder: FolderReference;

  /**
   * @param folder The folder whose checkpoints to list.
   * @example
   * ```ts
   * import { FolderReference, ListRequest } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new ListRequest(folder);
   * console.log(ListRequest.method);
   * ```
   */
  public constructor(folder: FolderReference);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { ListRequest } from "@noldova/checkpoints.protocol";
   *
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = ListRequest.fromJson({ folder: folderJson });
   * console.log(request.folder.path);
   * ```
   */
  public static fromJson(value: unknown): ListRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderReference, ListRequest } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new ListRequest(folder);
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A folder's checkpoints, newest first.
 */
export declare class CheckpointList {
  /**
   * The checkpoints, newest first.
   */
  public readonly checkpoints: readonly Checkpoint[];

  /**
   * @param checkpoints The checkpoints, newest first.
   * @example
   * ```ts
   * import { CheckpointList } from "@noldova/checkpoints.protocol";
   *
   * const list = new CheckpointList([]);
   * console.log(list.checkpoints.length);
   * ```
   */
  public constructor(checkpoints: readonly Checkpoint[]);

  /**
   * Reads a list from its wire form.
   *
   * @param value The wire form.
   * @returns The list.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a list: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { CheckpointList } from "@noldova/checkpoints.protocol";
   *
   * const list = CheckpointList.fromJson({ checkpoints: [] });
   * console.log(list.checkpoints.length);
   * ```
   */
  public static fromJson(value: unknown): CheckpointList;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CheckpointList } from "@noldova/checkpoints.protocol";
   *
   * const list = new CheckpointList([]);
   * console.log(JSON.stringify(list.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a path is on one side of a change.
 */
export declare class PathKind {
  /**
   * A file.
   */
  public static readonly File: PathKind;

  /**
   * A file its owner may run; Windows keeps no such mode, so there every file is a {@link PathKind.File}.
   */
  public static readonly Executable: PathKind;

  /**
   * A link, which is never followed.
   */
  public static readonly Link: PathKind;

  /**
   * A folder.
   */
  public static readonly Folder: PathKind;

  /**
   * The kind's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads a kind from its wire value.
   *
   * @param value The wire value.
   * @returns The kind.
   * @throws {ProtocolException} Thrown synchronously when the value names no kind.
   * @example
   * ```ts
   * import { PathKind } from "@noldova/checkpoints.protocol";
   *
   * console.log(PathKind.fromJson("File") === PathKind.File);
   * ```
   */
  public static fromJson(value: unknown): PathKind;

  /**
   * @returns The kind's wire value.
   * @example
   * ```ts
   * import { PathKind } from "@noldova/checkpoints.protocol";
   *
   * console.log(PathKind.Folder.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * How a path changed from one side of a comparison to the other.
 */
export declare class ChangeStatus {
  /**
   * The path is only on the side after.
   */
  public static readonly Added: ChangeStatus;

  /**
   * The path is only on the side before.
   */
  public static readonly Deleted: ChangeStatus;

  /**
   * The path's content changed, or it became executable or stopped being so.
   */
  public static readonly Modified: ChangeStatus;

  /**
   * The path changed between a file, a link and a folder.
   */
  public static readonly KindChanged: ChangeStatus;

  /**
   * A side couldn't read the path, so whether it changed is unknown; such a path is never reported as deleted.
   */
  public static readonly Unknown: ChangeStatus;

  /**
   * The status's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads a status from its wire value.
   *
   * @param value The wire value.
   * @returns The status.
   * @throws {ProtocolException} Thrown synchronously when the value names no status.
   * @example
   * ```ts
   * import { ChangeStatus } from "@noldova/checkpoints.protocol";
   *
   * console.log(ChangeStatus.fromJson("Added") === ChangeStatus.Added);
   * ```
   */
  public static fromJson(value: unknown): ChangeStatus;

  /**
   * @returns The status's wire value.
   * @example
   * ```ts
   * import { ChangeStatus } from "@noldova/checkpoints.protocol";
   *
   * console.log(ChangeStatus.KindChanged.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * A path as one side of a change has it.
 */
export declare class ChangeSide {
  /**
   * Whether Git would take the content as text: no NUL in its first 8,000 bytes, and at most 32 MiB. A folder is never text.
   */
  public readonly isText: boolean;

  /**
   * What the path is.
   */
  public readonly kind: PathKind;

  /**
   * The content's size in bytes, a link's being its target's, or `null` for a folder.
   */
  public readonly size: number | null;

  /**
   * @param kind What the path is.
   * @param size The content's size in bytes, or `null` for a folder.
   * @param isText Whether Git would take the content as text.
   * @throws {ProtocolException} Thrown synchronously when a folder has a size or is text, another kind has none, or the size isn't a whole
   * number of 0 or more.
   * @example
   * ```ts
   * import { ChangeSide, PathKind } from "@noldova/checkpoints.protocol";
   *
   * const side = new ChangeSide(PathKind.File, 1_024, true);
   * console.log(side.size);
   * ```
   */
  public constructor(kind: PathKind, size: number | null, isText: boolean);

  /**
   * Reads a side from its wire form.
   *
   * @param value The wire form.
   * @returns The side.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a side: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { ChangeSide } from "@noldova/checkpoints.protocol";
   *
   * const side = ChangeSide.fromJson({ kind: "Folder", size: null, isText: false });
   * console.log(side.kind.value);
   * ```
   */
  public static fromJson(value: unknown): ChangeSide;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { ChangeSide, PathKind } from "@noldova/checkpoints.protocol";
   *
   * const side = new ChangeSide(PathKind.File, 1_024, true);
   * console.log(JSON.stringify(side.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * One path that differs between the two sides of a comparison.
 */
export declare class Change {
  /**
   * The path on the side after, or `null` when it's only before, or unknown there.
   */
  public readonly after: ChangeSide | null;

  /**
   * The path on the side before, or `null` when it's only after, or unknown there.
   */
  public readonly before: ChangeSide | null;

  /**
   * The path, relative to the folder, with `/` between names.
   */
  public readonly path: string;

  /**
   * How the path changed.
   */
  public readonly status: ChangeStatus;

  /**
   * Why a side couldn't read the path, for a change whose status is {@link ChangeStatus.Unknown}; otherwise `null`.
   */
  public readonly unreadReason: UnreadReason | null;

  /**
   * @param path The path, relative to the folder, with `/` between names.
   * @param status How the path changed.
   * @param before The path on the side before, or `null`.
   * @param after The path on the side after, or `null`.
   * @param unreadReason Why a side couldn't read the path, or `null`.
   * @throws {ProtocolException} Thrown synchronously when the path has an empty name, `.` or `..`, the sides don't fit the status, or the
   * reason is given exactly when the status isn't {@link ChangeStatus.Unknown}.
   * @example
   * ```ts
   * import { Change, ChangeSide, ChangeStatus, PathKind } from "@noldova/checkpoints.protocol";
   *
   * const change = new Change("src/main.ts", ChangeStatus.Added, null, new ChangeSide(PathKind.File, 12, true), null);
   * console.log(change.status.value);
   * ```
   */
  public constructor(path: string, status: ChangeStatus, before: ChangeSide | null, after: ChangeSide | null, unreadReason: UnreadReason | null);

  /**
   * Reads a change from its wire form.
   *
   * @param value The wire form.
   * @returns The change.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a change: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { Change } from "@noldova/checkpoints.protocol";
   *
   * const change = Change.fromJson({ path: "notes.txt", status: "Deleted", before: { kind: "File", size: 3, isText: true }, after: null, unreadReason: null });
   * console.log(change.before?.size);
   * ```
   */
  public static fromJson(value: unknown): Change;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { Change, ChangeSide, ChangeStatus, PathKind } from "@noldova/checkpoints.protocol";
   *
   * const change = new Change("src/main.ts", ChangeStatus.Added, null, new ChangeSide(PathKind.File, 12, true), null);
   * console.log(JSON.stringify(change.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * How a comparison with the folder now found the folder's side: by walking the whole folder, or by taking the paths a
 * watch saw change since the folder's last capture and walking only those.
 */
export declare class CompareMethod {
  /**
   * The module's watch of the folder ran unbroken since before its last capture walked it, so the comparison walked only
   * the paths changed since then and those that differ between the checkpoint and that capture.
   */
  public static readonly Watch: CompareMethod;

  /**
   * The comparison walked the whole folder, or compared two checkpoints: the folder had no live watch, as after a restart,
   * a watch's overflow or error, a changed `.gitignore`, or on Linux when the folder needs more watches than are left.
   */
  public static readonly Walk: CompareMethod;

  /**
   * The method's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads a method from its wire value.
   *
   * @param value The wire value.
   * @returns The method.
   * @throws {ProtocolException} Thrown synchronously when the value names no method.
   * @example
   * ```ts
   * import { CompareMethod } from "@noldova/checkpoints.protocol";
   *
   * console.log(CompareMethod.fromJson("Watch") === CompareMethod.Watch);
   * ```
   */
  public static fromJson(value: unknown): CompareMethod;

  /**
   * @returns The method's wire value.
   * @example
   * ```ts
   * import { CompareMethod } from "@noldova/checkpoints.protocol";
   *
   * console.log(CompareMethod.Walk.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * Whether a comparison compared, and why not when it didn't.
 */
export declare class CompareOutcome {
  /**
   * The comparison compared the two sides.
   */
  public static readonly Compared: CompareOutcome;

  /**
   * The comparison was with the folder now, and the folder's path is missing, or the folder was deleted or renamed while it was walked; a missing folder is never compared as empty.
   */
  public static readonly FolderMissing: CompareOutcome;

  /**
   * The folder has no checkpoint with an id the request gave.
   */
  public static readonly CheckpointMissing: CompareOutcome;

  /**
   * The folder is the person's home folder or a folder above it, such as the file system's root, so it was neither compared nor walked nor watched; an app shows it as
   * checkpoints not covering the home folder itself.
   */
  public static readonly HomeFolder: CompareOutcome;

  /**
   * Whether the comparison compared.
   */
  public readonly isCompared: boolean;

  /**
   * The outcome's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an outcome from its wire value.
   *
   * @param value The wire value.
   * @returns The outcome.
   * @throws {ProtocolException} Thrown synchronously when the value names no outcome.
   * @example
   * ```ts
   * import { CompareOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(CompareOutcome.fromJson("Compared") === CompareOutcome.Compared);
   * ```
   */
  public static fromJson(value: unknown): CompareOutcome;

  /**
   * @returns The outcome's wire value.
   * @example
   * ```ts
   * import { CompareOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(CompareOutcome.CheckpointMissing.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * The request of `checkpoints.compare`: the changes from one of a folder's checkpoints to another, or to the folder now.
 */
export declare class CompareRequest {
  /**
   * The method's name, `"checkpoints.compare"`.
   */
  public static readonly method: string;

  /**
   * The folder whose checkpoints to compare.
   */
  public readonly folder: FolderReference;

  /**
   * The id of the checkpoint the changes start from.
   */
  public readonly from: string;

  /**
   * The id of the checkpoint the changes lead to, or `null` for the folder now.
   */
  public readonly to: string | null;

  /**
   * @param folder The folder whose checkpoints to compare.
   * @param from The id of the checkpoint the changes start from.
   * @param to The id of the checkpoint the changes lead to, or `null` for the folder now.
   * @throws {ProtocolException} Thrown synchronously when an id isn't a UUID of version 7.
   * @example
   * ```ts
   * import { CompareRequest, FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const request = new CompareRequest(new FolderReference("project-1", "/work/project"), "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f", null);
   * console.log(CompareRequest.method, request.toJson());
   * ```
   */
  public constructor(folder: FolderReference, from: string, to: string | null);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { CompareRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const other = "01928f6e-7a3c-7c4d-8e5f-0a1b2c3d4e5f";
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = CompareRequest.fromJson({ folder: folderJson, from: id, to: other });
   * console.log(request.to);
   * ```
   */
  public static fromJson(value: unknown): CompareRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CompareRequest, FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new CompareRequest(folder, id, null);
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a comparison found: the changes, or why it compared nothing.
 */
export declare class CompareResult {
  /**
   * The changes, in their paths' byte order; none when the outcome isn't {@link CompareOutcome.Compared}.
   */
  public readonly changes: readonly Change[];

  /**
   * How the comparison found the folder's side; {@link CompareMethod.Walk} for a comparison of two checkpoints, or one that compared nothing.
   */
  public readonly method: CompareMethod;

  /**
   * Whether the comparison compared.
   */
  public readonly outcome: CompareOutcome;

  /**
   * @param outcome Whether the comparison compared.
   * @param changes The changes.
   * @param method How the comparison found the folder's side; {@link CompareMethod.Walk} when left out.
   * @throws {ProtocolException} Thrown synchronously when an outcome other than {@link CompareOutcome.Compared} has changes.
   * @example
   * ```ts
   * import { CompareOutcome, CompareResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new CompareResult(CompareOutcome.CheckpointMissing, []);
   * console.log(result.outcome.isCompared);
   * ```
   */
  public constructor(outcome: CompareOutcome, changes: readonly Change[], method?: CompareMethod);

  /**
   * Reads a result from its wire form; one without `method`, as a module from before it sends, reads as {@link CompareMethod.Walk}.
   *
   * @param value The wire form.
   * @returns The result.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a result: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { CompareResult } from "@noldova/checkpoints.protocol";
   *
   * const result = CompareResult.fromJson({ outcome: "Compared", changes: [] });
   * console.log(result.changes.length);
   * ```
   */
  public static fromJson(value: unknown): CompareResult;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CompareOutcome, CompareResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new CompareResult(CompareOutcome.CheckpointMissing, []);
   * console.log(JSON.stringify(result.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a read's line diff compares the file with.
 */
export declare class DiffTarget {
  /**
   * The id of the checkpoint whose file the diff leads to, or `null` for the file in the folder now.
   */
  public readonly checkpoint: string | null;

  /**
   * @param checkpoint The id of the checkpoint whose file the diff leads to, or `null` for the folder now.
   * @throws {ProtocolException} Thrown synchronously when the id isn't a UUID of version 7.
   * @example
   * ```ts
   * import { DiffTarget } from "@noldova/checkpoints.protocol";
   *
   * const target = new DiffTarget(null);
   * console.log(target.checkpoint);
   * ```
   */
  public constructor(checkpoint: string | null);

  /**
   * Reads a target from its wire form.
   *
   * @param value The wire form.
   * @returns The target.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a target: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { DiffTarget } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const target = DiffTarget.fromJson({ checkpoint: id });
   * console.log(target.checkpoint);
   * ```
   */
  public static fromJson(value: unknown): DiffTarget;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { DiffTarget } from "@noldova/checkpoints.protocol";
   *
   * const target = new DiffTarget(null);
   * console.log(JSON.stringify(target.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * Whether a read gave content, and why not when it didn't.
 */
export declare class ReadOutcome {
  /**
   * The read gave the content, or the line diff.
   */
  public static readonly Read: ReadOutcome;

  /**
   * The diff was with the folder now, and the folder's path is missing.
   */
  public static readonly FolderMissing: ReadOutcome;

  /**
   * The folder has no checkpoint with an id the request gave.
   */
  public static readonly CheckpointMissing: ReadOutcome;

  /**
   * No side holds the path as a file or a link.
   */
  public static readonly PathMissing: ReadOutcome;

  /**
   * A side couldn't read the path.
   */
  public static readonly Unknown: ReadOutcome;

  /**
   * A side of the diff isn't text, so it has no line diff.
   */
  public static readonly Binary: ReadOutcome;

  /**
   * Whether the read gave content.
   */
  public readonly isRead: boolean;

  /**
   * The outcome's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an outcome from its wire value.
   *
   * @param value The wire value.
   * @returns The outcome.
   * @throws {ProtocolException} Thrown synchronously when the value names no outcome.
   * @example
   * ```ts
   * import { ReadOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(ReadOutcome.fromJson("Read") === ReadOutcome.Read);
   * ```
   */
  public static fromJson(value: unknown): ReadOutcome;

  /**
   * @returns The outcome's wire value.
   * @example
   * ```ts
   * import { ReadOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(ReadOutcome.Binary.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * The request of `checkpoints.read`: one file's content at a checkpoint, or its line diff from that checkpoint to a target.
 */
export declare class ReadRequest {
  /**
   * The method's name, `"checkpoints.read"`.
   */
  public static readonly method: string;

  /**
   * What the line diff leads to, or `null` for the file's content.
   */
  public readonly against: DiffTarget | null;

  /**
   * The id of the checkpoint to read the file at, where the line diff starts.
   */
  public readonly checkpoint: string;

  /**
   * The folder whose checkpoint to read.
   */
  public readonly folder: FolderReference;

  /**
   * The most bytes to give, from 1 to 16 MiB; a line diff is cut at its last whole line within it.
   */
  public readonly limit: number;

  /**
   * The file's path, relative to the folder, with `/` between names.
   */
  public readonly path: string;

  /**
   * @param folder The folder whose checkpoint to read.
   * @param checkpoint The id of the checkpoint to read the file at.
   * @param path The file's path, relative to the folder, with `/` between names.
   * @param against What the line diff leads to, or `null` for the file's content.
   * @param limit The most bytes to give, from 1 to 16 MiB.
   * @throws {ProtocolException} Thrown synchronously when the id isn't a UUID of version 7, the path has an empty name, `.` or `..`, or the
   * limit isn't a whole number from 1 to 16 MiB.
   * @example
   * ```ts
   * import { DiffTarget, FolderReference, ReadRequest } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new ReadRequest(folder, "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f", "src/main.ts", new DiffTarget(null), 65536);
   * console.log(ReadRequest.method, request.toJson());
   * ```
   */
  public constructor(folder: FolderReference, checkpoint: string, path: string, against: DiffTarget | null, limit: number);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { ReadRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = ReadRequest.fromJson({ folder: folderJson, checkpoint: id, path: "src/main.ts", against: null, limit: 1 });
   * console.log(request.against);
   * ```
   */
  public static fromJson(value: unknown): ReadRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { DiffTarget, FolderReference, ReadRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new ReadRequest(folder, id, "src/main.ts", new DiffTarget(null), 65_536);
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a read gave: the bytes up to the request's limit, and the size of the whole, or why it gave none. The wire form holds the
 * bytes as base64 text.
 */
export declare class ReadResult {
  /**
   * The file's bytes, or the line diff's, as Git writes it from its first `@@` line; empty when the outcome isn't {@link ReadOutcome.Read}.
   */
  public readonly content: Uint8Array;

  /**
   * Whether the read gave content.
   */
  public readonly outcome: ReadOutcome;

  /**
   * The size in bytes of the whole file or line diff, of which the content may be only the start.
   */
  public readonly size: number;

  /**
   * @param outcome Whether the read gave content.
   * @param content The bytes up to the request's limit.
   * @param size The size in bytes of the whole.
   * @throws {ProtocolException} Thrown synchronously when an outcome other than {@link ReadOutcome.Read} has content or a size, the size
   * isn't a whole number of 0 or more, or the content is longer than the size.
   * @example
   * ```ts
   * import { ReadOutcome, ReadResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new ReadResult(ReadOutcome.Read, new Uint8Array([104, 105]), 5);
   * console.log(result.isCut);
   * ```
   */
  public constructor(outcome: ReadOutcome, content: Uint8Array, size: number);

  /**
   * Whether the content is only the start of the whole, cut at the request's limit.
   * @example
   * ```ts
   * import { ReadOutcome, ReadResult } from "@noldova/checkpoints.protocol";
   *
   * console.log(new ReadResult(ReadOutcome.Read, new Uint8Array([104, 105]), 2).isCut);
   * ```
   */
  public get isCut(): boolean;

  /**
   * Reads a result from its wire form.
   *
   * @param value The wire form.
   * @returns The result.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a result: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses, such as content that isn't base64 text.
   * @example
   * ```ts
   * import { ReadResult } from "@noldova/checkpoints.protocol";
   *
   * const result = ReadResult.fromJson({ outcome: "Read", content: "aGk=", isCut: false, size: 2 });
   * console.log(result.content.length);
   * ```
   */
  public static fromJson(value: unknown): ReadResult;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { ReadOutcome, ReadResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new ReadResult(ReadOutcome.Read, new Uint8Array([104, 105]), 5);
   * console.log(JSON.stringify(result.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a restore does to one path.
 */
export declare class RestoreAction {
  /**
   * The checkpoint holds the path and the folder now doesn't, so the restore writes it.
   */
  public static readonly Write: RestoreAction;

  /**
   * Both hold the path, with other content or another kind, so the restore replaces it.
   */
  public static readonly Replace: RestoreAction;

  /**
   * The folder now holds the path and the checkpoint doesn't, so the restore deletes it.
   */
  public static readonly Delete: RestoreAction;

  /**
   * The action's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an action from its wire value.
   *
   * @param value The wire value.
   * @returns The action.
   * @throws {ProtocolException} Thrown synchronously when the value names no action.
   * @example
   * ```ts
   * import { RestoreAction } from "@noldova/checkpoints.protocol";
   *
   * console.log(RestoreAction.fromJson("Write") === RestoreAction.Write);
   * ```
   */
  public static fromJson(value: unknown): RestoreAction;

  /**
   * @returns The action's wire value.
   * @example
   * ```ts
   * import { RestoreAction } from "@noldova/checkpoints.protocol";
   *
   * console.log(RestoreAction.Delete.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * Why a restore leaves a path as it is.
 */
export declare class KeepReason {
  /**
   * The path is a `.git`, or a name Git treats as one, which a restore never reads, writes, replaces or deletes.
   */
  public static readonly Repository: KeepReason;

  /**
   * The path is a folder that holds a `.git` at any depth, which a restore never moves, replaces, renames or removes; the files
   * inside it are restored each on its own.
   */
  public static readonly RepositoryFolder: KeepReason;

  /**
   * The checkpoint followed the ignore files, and its rules or the folder's current ones ignore the path.
   */
  public static readonly Ignored: KeepReason;

  /**
   * The checkpoint couldn't read the path, so it keeps no content for it, or the path is the place of one of the app's own databases, which a restore never writes.
   */
  public static readonly Unread: KeepReason;

  /**
   * The path is a link, and this system won't let the module create one.
   */
  public static readonly LinkUnsupported: KeepReason;

  /**
   * The checkpoint didn't keep the file, since it was over 10 MiB when the checkpoint was taken.
   */
  public static readonly TooLarge: KeepReason;

  /**
   * The reason's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads a reason from its wire value.
   *
   * @param value The wire value.
   * @returns The reason.
   * @throws {ProtocolException} Thrown synchronously when the value names no reason.
   * @example
   * ```ts
   * import { KeepReason } from "@noldova/checkpoints.protocol";
   *
   * console.log(KeepReason.fromJson("Repository") === KeepReason.Repository);
   * ```
   */
  public static fromJson(value: unknown): KeepReason;

  /**
   * @returns The reason's wire value.
   * @example
   * ```ts
   * import { KeepReason } from "@noldova/checkpoints.protocol";
   *
   * console.log(KeepReason.LinkUnsupported.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * One path a restore changes: what it does, and the path's side now and in the checkpoint.
 */
export declare class RestoreStep {
  /**
   * What the restore does to the path.
   */
  public readonly action: RestoreAction;

  /**
   * The path in the checkpoint, or `null` for a {@link RestoreAction.Delete}.
   */
  public readonly after: ChangeSide | null;

  /**
   * The path in the folder now, or `null` for a {@link RestoreAction.Write}.
   */
  public readonly before: ChangeSide | null;

  /**
   * The path, relative to the folder, with `/` between its names.
   */
  public readonly path: string;

  /**
   * @param path The path, relative to the folder.
   * @param action What the restore does to the path.
   * @param before The path in the folder now, or `null` for a write.
   * @param after The path in the checkpoint, or `null` for a delete.
   * @throws {ProtocolException} Thrown synchronously when the path isn't relative to the folder, or a side is missing or present against the action.
   * @example
   * ```ts
   * import { ChangeSide, PathKind, RestoreAction, RestoreStep } from "@noldova/checkpoints.protocol";
   *
   * const step = new RestoreStep("src/main.ts", RestoreAction.Write, null, new ChangeSide(PathKind.File, 12, true));
   * console.log(step.action.value);
   * ```
   */
  public constructor(path: string, action: RestoreAction, before: ChangeSide | null, after: ChangeSide | null);

  /**
   * Reads a step from its wire form.
   *
   * @param value The wire form.
   * @returns The step.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a step: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { RestoreStep } from "@noldova/checkpoints.protocol";
   *
   * const step = RestoreStep.fromJson({ path: "old.txt", action: "Delete", before: { kind: "File", size: 3, isText: true }, after: null });
   * console.log(step.after);
   * ```
   */
  public static fromJson(value: unknown): RestoreStep;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { ChangeSide, PathKind, RestoreAction, RestoreStep } from "@noldova/checkpoints.protocol";
   *
   * const step = new RestoreStep("src/main.ts", RestoreAction.Write, null, new ChangeSide(PathKind.File, 12, true));
   * console.log(JSON.stringify(step.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * One path a restore leaves as it is, and why.
 */
export declare class KeptPath {
  /**
   * The path, relative to the folder, with `/` between its names.
   */
  public readonly path: string;

  /**
   * Why the restore leaves it.
   */
  public readonly reason: KeepReason;

  /**
   * @param path The path, relative to the folder.
   * @param reason Why the restore leaves it.
   * @throws {ProtocolException} Thrown synchronously when the path isn't relative to the folder.
   * @example
   * ```ts
   * import { KeepReason, KeptPath } from "@noldova/checkpoints.protocol";
   *
   * const kept = new KeptPath(".git", KeepReason.Repository);
   * console.log(kept.reason.value);
   * ```
   */
  public constructor(path: string, reason: KeepReason);

  /**
   * Reads a kept path from its wire form.
   *
   * @param value The wire form.
   * @returns The kept path.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a kept path: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { KeptPath } from "@noldova/checkpoints.protocol";
   *
   * const kept = KeptPath.fromJson({ path: "vendor/lib/.git", reason: "RepositoryFolder" });
   * console.log(kept.path);
   * ```
   */
  public static fromJson(value: unknown): KeptPath;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { KeepReason, KeptPath } from "@noldova/checkpoints.protocol";
   *
   * const kept = new KeptPath(".git", KeepReason.Repository);
   * console.log(JSON.stringify(kept.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A restore's plan: what it writes, replaces and deletes, what stays as it is and why, the space it needs, and the state of the
 * folder it was planned on. A restore carries out a plan only while the folder is still in that state.
 */
export declare class RestorePlan {
  /**
   * The bytes the restore writes into the folder.
   */
  public readonly bytesToWrite: number;

  /**
   * The id of the checkpoint the plan restores.
   */
  public readonly checkpoint: string;

  /**
   * The paths among the steps' that the restore writes as the earlier checkpoint had them, since they changed as the checkpoint's time
   * began, in their paths' byte order; such a file, if the person also changed it since the earlier checkpoint, comes back as it was
   * then rather than as the checkpoint's time found it.
   */
  public readonly earlierPaths: readonly string[];

  /**
   * The paths the restore is limited to, as its preview asked, or `null` for the whole folder; the restore plans again with them. The
   * wire form always holds the paths, as `null` for the whole folder, and a wire form without them is refused.
   */
  public readonly paths: readonly string[] | null;

  /**
   * The free space in bytes the restore needs, on the folder's volume and the store's together.
   */
  public readonly spaceNeeded: number;

  /**
   * The SHA-256 of the folder's state when planned, in lowercase hexadecimal: each planned path's state and each folder's file id on
   * its way from the root.
   */
  public readonly state: string;

  /**
   * The paths that stay as they are, in their paths' byte order.
   */
  public readonly stays: readonly KeptPath[];

  /**
   * The paths the restore changes, in their paths' byte order.
   */
  public readonly steps: readonly RestoreStep[];

  /**
   * @param checkpoint The id of the checkpoint the plan restores, a lowercase UUID version 7.
   * @param steps The paths the restore changes.
   * @param stays The paths that stay as they are.
   * @param bytesToWrite The bytes the restore writes.
   * @param spaceNeeded The free space in bytes the restore needs.
   * @param state The SHA-256 of the folder's state when planned.
   * @param paths The paths the restore is limited to, or `null` for the whole folder.
   * @param earlierPaths The steps' paths that the restore writes as the earlier checkpoint had them; none by default.
   * @throws {ProtocolException} Thrown synchronously when the id isn't a lowercase UUID version 7, a size isn't a whole number of 0 or
   * more, the state isn't a lowercase SHA-256 in hexadecimal, a path has an empty name, "." or "..", or holds "\" on any system, or an
   * earlier path is no step's or is named twice.
   * @example
   * ```ts
   * import { KeepReason, KeptPath, RestorePlan } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const state = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
   * const plan = new RestorePlan(id, [], [new KeptPath(".git", KeepReason.Repository)], 0, 0, state, null);
   * console.log(plan.paths);
   * ```
   */
  public constructor(
    checkpoint: string, steps: readonly RestoreStep[], stays: readonly KeptPath[], bytesToWrite: number, spaceNeeded: number, state: string,
    paths: readonly string[] | null, earlierPaths?: readonly string[]);

  /**
   * Reads a plan from its wire form.
   *
   * @param value The wire form.
   * @returns The plan.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a plan: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { RestorePlan } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const state = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
   * const plan = RestorePlan.fromJson({
   *   checkpoint: id, steps: [], stays: [], bytesToWrite: 0, spaceNeeded: 0, state, paths: ["src"], earlierPaths: []
   * });
   * console.log(plan.paths);
   * ```
   */
  public static fromJson(value: unknown): RestorePlan;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { KeepReason, KeptPath, RestorePlan } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const state = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
   * const plan = new RestorePlan(id, [], [new KeptPath(".git", KeepReason.Repository)], 0, 0, state, null);
   * console.log(JSON.stringify(plan.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * Whether a preview gave a plan, and why not when it didn't.
 */
export declare class PreviewOutcome {
  /**
   * The preview gave a plan.
   */
  public static readonly Planned: PreviewOutcome;

  /**
   * The folder's store holds no checkpoint with that id.
   */
  public static readonly CheckpointMissing: PreviewOutcome;

  /**
   * The folder's path is missing, or the folder was deleted or renamed while it was walked.
   */
  public static readonly FolderMissing: PreviewOutcome;

  /**
   * A restore of the folder is running, or was interrupted and couldn't be rolled back, or the module couldn't find out whether one
   * holds the folder, for example after a disk error.
   */
  public static readonly HeldUp: PreviewOutcome;

  /**
   * The folder is the person's home folder or a folder above it, such as the file system's root, so it was neither planned nor walked; an app shows it as
   * checkpoints not covering the home folder itself.
   */
  public static readonly HomeFolder: PreviewOutcome;

  /**
   * Whether the preview gave a plan.
   */
  public readonly isPlanned: boolean;

  /**
   * The outcome's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an outcome from its wire value.
   *
   * @param value The wire value.
   * @returns The outcome.
   * @throws {ProtocolException} Thrown synchronously when the value names no outcome.
   * @example
   * ```ts
   * import { PreviewOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(PreviewOutcome.fromJson("Planned") === PreviewOutcome.Planned);
   * ```
   */
  public static fromJson(value: unknown): PreviewOutcome;

  /**
   * @returns The outcome's wire value.
   * @example
   * ```ts
   * import { PreviewOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(PreviewOutcome.HeldUp.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * The parameters of `checkpoints.previewRestore`: the folder, the checkpoint to plan a restore of, and the paths the restore is limited
 * to, if any.
 */
export declare class PreviewRequest {
  /**
   * The method's name, `"checkpoints.previewRestore"`.
   */
  public static readonly method: string;

  /**
   * The id of the checkpoint to restore.
   */
  public readonly checkpoint: string;

  /**
   * The folder to restore.
   */
  public readonly folder: FolderReference;

  /**
   * The paths the restore is limited to, relative to the folder with "/" between names, or `null` for the whole folder. Each must equal
   * the module's own path for it exactly, as a comparison gives it, letter case and Unicode normalisation included; one holding "\"
   * is refused on every system. The wire form always holds the paths, as `null` for the whole folder, and a wire form without them is
   * refused. The plan changes only paths at or under one of them, and a folder above one that the checkpoint holds as a folder and the
   * folder now holds as something else; everything else stays as it is now and is left out of the plan's state. A checkpoint captured
   * with paths is restored only at or under those, whatever paths the preview gives.
   */
  public readonly paths: readonly string[] | null;

  /**
   * @param folder The folder to restore.
   * @param checkpoint The id of the checkpoint to restore, a lowercase UUID version 7.
   * @param paths The paths the restore is limited to, or `null` for the whole folder.
   * @throws {ProtocolException} Thrown synchronously when the id isn't a lowercase UUID version 7, or a path has an empty name, "." or
   * "..", or holds "\" on any system.
   * @example
   * ```ts
   * import { FolderReference, PreviewRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new PreviewRequest(folder, id, ["src/main.ts"]);
   * console.log(request.paths);
   * ```
   */
  public constructor(folder: FolderReference, checkpoint: string, paths: readonly string[] | null);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { PreviewRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = PreviewRequest.fromJson({ folder: folderJson, checkpoint: id, paths: null });
   * console.log(request.paths);
   * ```
   */
  public static fromJson(value: unknown): PreviewRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderReference, PreviewRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new PreviewRequest(folder, id, ["src/main.ts"]);
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a preview gave: the plan, or why it gave none.
 */
export declare class PreviewResult {
  /**
   * Whether the preview gave a plan.
   */
  public readonly outcome: PreviewOutcome;

  /**
   * The plan, or `null` when the outcome isn't {@link PreviewOutcome.Planned}.
   */
  public readonly plan: RestorePlan | null;

  /**
   * @param outcome Whether the preview gave a plan.
   * @param plan The plan, or `null`.
   * @throws {ProtocolException} Thrown synchronously when the result holds a plan other than exactly when its outcome is {@link
   * PreviewOutcome.Planned}.
   * @example
   * ```ts
   * import { PreviewOutcome, PreviewResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new PreviewResult(PreviewOutcome.HeldUp, null);
   * console.log(result.outcome.isPlanned);
   * ```
   */
  public constructor(outcome: PreviewOutcome, plan: RestorePlan | null);

  /**
   * Reads a result from its wire form.
   *
   * @param value The wire form.
   * @returns The result.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a result: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { PreviewResult } from "@noldova/checkpoints.protocol";
   *
   * const result = PreviewResult.fromJson({ outcome: "FolderMissing", plan: null });
   * console.log(result.plan);
   * ```
   */
  public static fromJson(value: unknown): PreviewResult;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { PreviewOutcome, PreviewResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new PreviewResult(PreviewOutcome.HeldUp, null);
   * console.log(JSON.stringify(result.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * Whether a restore finished, and why not when it didn't.
 */
export declare class RestoreOutcome {
  /**
   * The folder holds the checkpoint's files, apart from the paths the plan keeps.
   */
  public static readonly Restored: RestoreOutcome;

  /**
   * The folder has changed since the plan, so nothing was changed; a fresh preview gives a plan for the folder now.
   */
  public static readonly MovedOn: RestoreOutcome;

  /**
   * The folder's store holds no checkpoint with the plan's id.
   */
  public static readonly CheckpointMissing: RestoreOutcome;

  /**
   * The folder's path is missing, or the folder was deleted or renamed while it was walked; nothing was restored.
   */
  public static readonly FolderMissing: RestoreOutcome;

  /**
   * The folder's volume or the store's lacks the space the restore needs, so nothing was changed.
   */
  public static readonly LowDiskSpace: RestoreOutcome;

  /**
   * Another restore of the folder is running, or was interrupted and couldn't be rolled back, or the module couldn't find out whether
   * one holds the folder, for example after a disk error.
   */
  public static readonly HeldUp: RestoreOutcome;

  /**
   * The restore started, then undid what it had changed: another program wrote a path it was changing, or a step failed. Every path is
   * as it was before the restore, or a file stays there, in two cases: another program saved or changed it since, or it is a copy of the
   * restore's own that was cut off and couldn't be taken away, or that nothing tells from a file another program changed. The result's
   * `notPutBack` names the earlier file, kept in a folder beside it, or, where nothing was before the restore, the file that stays, in `.`.
   */
  public static readonly RolledBack: RestoreOutcome;

  /**
   * The checkpoint taken before the restore would write over 1 GiB of new and changed content, so it wasn't taken and nothing was
   * changed; the result gives that size and the limit.
   */
  public static readonly TooLarge: RestoreOutcome;

  /**
   * The folder is the person's home folder or a folder above it, such as the file system's root, so it was neither restored nor walked nor watched, and no checkpoint was taken before it; an app shows it as
   * checkpoints not covering the home folder itself.
   */
  public static readonly HomeFolder: RestoreOutcome;

  /**
   * Whether the restore finished.
   */
  public readonly isRestored: boolean;

  /**
   * The outcome's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an outcome from its wire value.
   *
   * @param value The wire value.
   * @returns The outcome.
   * @throws {ProtocolException} Thrown synchronously when the value names no outcome.
   * @example
   * ```ts
   * import { RestoreOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(RestoreOutcome.fromJson("Restored") === RestoreOutcome.Restored);
   * ```
   */
  public static fromJson(value: unknown): RestoreOutcome;

  /**
   * @returns The outcome's wire value.
   * @example
   * ```ts
   * import { RestoreOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(RestoreOutcome.RolledBack.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * The parameters of `checkpoints.restore`: the folder and the plan the person accepted.
 */
export declare class RestoreRequest {
  /**
   * The method's name, `"checkpoints.restore"`.
   */
  public static readonly method: string;

  /**
   * The folder to restore.
   */
  public readonly folder: FolderReference;

  /**
   * The plan the person accepted, as its preview gave it.
   */
  public readonly plan: RestorePlan;

  /**
   * Whether the result carries {@link RestoreResult.undo}, the plan that undoes the restore, so the caller needs no
   * preview of the checkpoint taken before it. The wire form holds the field only when it's `true`, so a module from
   * before the field was added still takes every request that doesn't ask for it.
   */
  public readonly withUndo: boolean;

  /**
   * @param folder The folder to restore.
   * @param plan The plan the person accepted.
   * @param withUndo Whether the result carries the plan that undoes the restore; `false`, the default.
   * @example
   * ```ts
   * import { FolderReference, RestorePlan, RestoreRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const state = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new RestoreRequest(folder, new RestorePlan(id, [], [], 0, 0, state, null));
   * console.log(RestoreRequest.method);
   * ```
   */
  public constructor(folder: FolderReference, plan: RestorePlan, withUndo?: boolean);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { RestoreRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const state = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = RestoreRequest.fromJson({ folder: folderJson, plan: { checkpoint: id, steps: [], stays: [], bytesToWrite: 0, spaceNeeded: 0, state, paths: null, earlierPaths: [] } });
   * console.log(request.plan.checkpoint);
   * ```
   */
  public static fromJson(value: unknown): RestoreRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderReference, RestorePlan, RestoreRequest } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const state = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new RestoreRequest(folder, new RestorePlan(id, [], [], 0, 0, state, null));
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a restore did: its outcome, the checkpoint taken before it, which is the person's undo, and any checkpoint that keeps what
 * another program wrote while it ran.
 */
export declare class RestoreResult {
  /**
   * The checkpoint taken before the restore, or `null` when the outcome is neither {@link RestoreOutcome.Restored} nor
   * {@link RestoreOutcome.RolledBack}.
   */
  public readonly before: Checkpoint | null;

  /**
   * The most new and changed content a checkpoint writes, 1 GiB, when the outcome is {@link RestoreOutcome.TooLarge}, or `null`.
   */
  public readonly contentLimit: number | null;

  /**
   * The bytes of new and changed content the checkpoint taken before the restore would have written, as far as they were counted, when the
   * outcome is {@link RestoreOutcome.TooLarge}, or `null`. The count ends once it is over the limit, so there may be more.
   */
  public readonly contentSize: number | null;

  /**
   * The folders the restore made for what it couldn't put in its place, such as the earlier version of a file another program
   * wrote meanwhile, and the files in each, and the restored folder itself, as `.`, with each file that stays where nothing was
   * before the restore, once it was undone ({@link FilesNotPutBack.folder}); empty when there are none, as nearly always. The wire form
   * holds the field only when it isn't empty, so a caller from before it was added still reads every other result.
   */
  public readonly notPutBack: readonly FilesNotPutBack[];

  /**
   * Whether the restore finished.
   */
  public readonly outcome: RestoreOutcome;

  /**
   * The checkpoint, labelled as recovered after the restore, that keeps the paths another program changed while they were moved
   * aside, or `null` when there were none or the outcome isn't {@link RestoreOutcome.Restored}.
   */
  public readonly recovered: Checkpoint | null;

  /**
   * The plan that undoes the restore, when the request asked for it with {@link RestoreRequest.withUndo} and the outcome is
   * {@link RestoreOutcome.Restored}, or `null`: a plan of {@link before} at the paths the restore changed, as a preview of
   * them would give it, to pass to `checkpoints.restore` as it is. The wire form holds the field only when it isn't
   * `null`, so a caller from before it was added still reads every result.
   */
  public readonly undo: RestorePlan | null;

  /**
   * @param outcome Whether the restore finished.
   * @param before The checkpoint taken before the restore, or `null`.
   * @param recovered The checkpoint that keeps what another program wrote, or `null`.
   * @param contentSize The bytes of content to write, when the outcome is {@link RestoreOutcome.TooLarge}, or `null`, the default.
   * @param contentLimit The content limit in bytes, when the outcome is {@link RestoreOutcome.TooLarge}, or `null`, the default.
   * @param undo The plan that undoes the restore, or `null`, the default.
   * @param notPutBack The folders the restore made for what it couldn't put in its place, and `.` for files that stay in the restored
   * folder itself, none by default.
   * @throws {ProtocolException} Thrown synchronously when the result holds a checkpoint before other than exactly when its outcome is
   * {@link RestoreOutcome.Restored} or {@link RestoreOutcome.RolledBack}, a recovered one or an undo when it isn't Restored, or the content size
   * and its limit other than exactly when it is TooLarge, or a size isn't a whole number of bytes.
   * @example
   * ```ts
   * import { RestoreOutcome, RestoreResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new RestoreResult(RestoreOutcome.MovedOn, null, null);
   * console.log(result.outcome.isRestored);
   * ```
   */
  public constructor(
    outcome: RestoreOutcome, before: Checkpoint | null, recovered: Checkpoint | null, contentSize?: number | null, contentLimit?: number | null, undo?: RestorePlan | null,
    notPutBack?: readonly FilesNotPutBack[]);

  /**
   * Reads a result from its wire form.
   *
   * @param value The wire form.
   * @returns The result.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a result: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { RestoreResult } from "@noldova/checkpoints.protocol";
   *
   * const result = RestoreResult.fromJson({ outcome: "HeldUp", before: null, recovered: null, contentSize: null, contentLimit: null });
   * console.log(result.before);
   * ```
   */
  public static fromJson(value: unknown): RestoreResult;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { RestoreOutcome, RestoreResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new RestoreResult(RestoreOutcome.MovedOn, null, null);
   * console.log(JSON.stringify(result.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A request for every folder's space used, the `checkpoints.storage` method; it names no folder.
 */
export declare class StorageRequest {
  /**
   * The method's name, `"checkpoints.storage"`.
   */
  public static readonly method: string;

  /**
   * Creates the request, which names no folder.
   * @example
   * ```ts
   * import { StorageRequest } from "@noldova/checkpoints.protocol";
   *
   * const request = new StorageRequest();
   * console.log(StorageRequest.method);
   * ```
   */
  public constructor();

  /**
   * Reads a request from its wire form, an empty object.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { StorageRequest } from "@noldova/checkpoints.protocol";
   *
   * const request = StorageRequest.fromJson({});
   * console.log(request.toJson());
   * ```
   */
  public static fromJson(value: unknown): StorageRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { StorageRequest } from "@noldova/checkpoints.protocol";
   *
   * const request = new StorageRequest();
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * One folder's space used.
 */
export declare class FolderUsage {
  /**
   * The sum of the sizes of the folder's store's files, in bytes, as they were while the store was read: a capture or the store's
   * housekeeping running then may change it at once.
   */
  public readonly bytes: number;

  /**
   * The identity the folder's checkpoints are kept under.
   */
  public readonly identity: string;

  /**
   * Whether a restore of the folder stopped partway and still waits to be finished or undone, by
   * {@link CheckpointsService.finishRestoreAsync} or by the next call that needs the folder; also when it stopped before it began to
   * change the folder, and when the module can't read its record of the restore. A restore running now hasn't stopped. The wire form holds the field only when it is `true`.
   */
  public readonly isRestoreStopped: boolean;

  /**
   * The folder's absolute path at its last capture, or `null` when the store can't say.
   */
  public readonly path: string | null;

  /**
   * @param identity The identity, 1 to 64 lower-case letters, digits and `-`.
   * @param path The folder's absolute path at its last capture, or `null`.
   * @param bytes The space used, a whole number of bytes, 0 or more.
   * @param isRestoreStopped Whether a restore of the folder stopped partway; `false` by default.
   * @throws {ProtocolException} Thrown synchronously when the identity, the path or the size isn't valid.
   * @example
   * ```ts
   * import { FolderUsage } from "@noldova/checkpoints.protocol";
   *
   * const usage = new FolderUsage("project-1", "/work/project", 4_096);
   * console.log(usage.bytes);
   * ```
   */
  public constructor(identity: string, path: string | null, bytes: number, isRestoreStopped?: boolean);

  /**
   * Reads a folder's space used from its wire form.
   *
   * @param value The wire form.
   * @returns The folder's space used.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a folder's space used: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { FolderUsage } from "@noldova/checkpoints.protocol";
   *
   * const usage = FolderUsage.fromJson({ identity: "project-1", path: null, bytes: 0 });
   * console.log(usage.path);
   * ```
   */
  public static fromJson(value: unknown): FolderUsage;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderUsage } from "@noldova/checkpoints.protocol";
   *
   * const usage = new FolderUsage("project-1", "/work/project", 4_096);
   * console.log(JSON.stringify(usage.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * Every folder's space used, the answer to `checkpoints.storage`.
 */
export declare class StorageList {
  /**
   * The folders, the largest first, and folders of the same size by identity.
   */
  public readonly folders: readonly FolderUsage[];

  /**
   * @param folders The folders, the largest first.
   * @example
   * ```ts
   * import { FolderUsage, StorageList } from "@noldova/checkpoints.protocol";
   *
   * const list = new StorageList([new FolderUsage("project-1", "/work/project", 4_096)]);
   * console.log(list.folders.length);
   * ```
   */
  public constructor(folders: readonly FolderUsage[]);

  /**
   * Reads a list from its wire form.
   *
   * @param value The wire form.
   * @returns The list.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a list: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { StorageList } from "@noldova/checkpoints.protocol";
   *
   * const list = StorageList.fromJson({ folders: [{ identity: "project-1", path: null, bytes: 0 }] });
   * console.log(list.folders[0]?.bytes);
   * ```
   */
  public static fromJson(value: unknown): StorageList;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderUsage, StorageList } from "@noldova/checkpoints.protocol";
   *
   * const list = new StorageList([new FolderUsage("project-1", "/work/project", 4_096)]);
   * console.log(JSON.stringify(list.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * How a folder's delete ended.
 */
export declare class DeleteFolderOutcome {
  /**
   * The folder's checkpoints are deleted, or it had none; its next capture starts a new store.
   */
  public static readonly Deleted: DeleteFolderOutcome;

  /**
   * A restore of the folder was interrupted and can't be finished or undone yet, so nothing was deleted: its journal is what puts the
   * folder's files right. Also when the module couldn't look the folder of such a restore up, for example after a disk error.
   */
  public static readonly HeldUp: DeleteFolderOutcome;

  /**
   * The outcome's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an outcome from its wire value.
   *
   * @param value The wire value.
   * @returns The outcome.
   * @throws {ProtocolException} Thrown synchronously when the value names no outcome.
   * @example
   * ```ts
   * import { DeleteFolderOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(DeleteFolderOutcome.fromJson("Deleted") === DeleteFolderOutcome.Deleted);
   * ```
   */
  public static fromJson(value: unknown): DeleteFolderOutcome;

  /**
   * @returns The outcome's wire value.
   * @example
   * ```ts
   * import { DeleteFolderOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(DeleteFolderOutcome.HeldUp.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * A request to delete all of a folder's checkpoints, the `checkpoints.deleteFolder` method.
 */
export declare class DeleteFolderRequest {
  /**
   * The method's name, `"checkpoints.deleteFolder"`.
   */
  public static readonly method: string;

  /**
   * The folder whose checkpoints to delete; its path is where an interrupted restore of it is finished or undone first.
   */
  public readonly folder: FolderReference;

  /**
   * Whether to delete the checkpoints also while a restore that stopped in the folder can't be finished or undone. The folder then
   * stays as the restore left it, and nothing can finish or undo that restore any more. It is `false` unless the caller asks for
   * it, and the wire form holds the field only when it is `true`.
   */
  public readonly givesUpRestore: boolean;

  /**
   * @param folder The folder whose checkpoints to delete.
   * @param givesUpRestore Whether to delete them also while a stopped restore can't be finished or undone; `false` by default.
   * @example
   * ```ts
   * import { DeleteFolderRequest, FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new DeleteFolderRequest(folder);
   * console.log(DeleteFolderRequest.method);
   * ```
   */
  public constructor(folder: FolderReference, givesUpRestore?: boolean);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { DeleteFolderRequest } from "@noldova/checkpoints.protocol";
   *
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = DeleteFolderRequest.fromJson({ folder: folderJson });
   * console.log(request.folder.identity);
   * ```
   */
  public static fromJson(value: unknown): DeleteFolderRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { DeleteFolderRequest, FolderReference } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new DeleteFolderRequest(folder);
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A request to let go of what the module runs for a folder the app no longer uses, the `checkpoints.releaseFolder` method: the
 * folder's watch, Git's fsmonitor daemon on macOS and Windows, and Git's readers of its store. Its checkpoints are kept.
 */
export declare class ReleaseFolderRequest {
  /**
   * The method's name, `"checkpoints.releaseFolder"`.
   */
  public static readonly method: string;

  /**
   * The folder to let go of.
   */
  public readonly folder: FolderReference;

  /**
   * @param folder The folder to let go of.
   * @example
   * ```ts
   * import { FolderReference, ReleaseFolderRequest } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new ReleaseFolderRequest(folder);
   * console.log(ReleaseFolderRequest.method);
   * ```
   */
  public constructor(folder: FolderReference);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { ReleaseFolderRequest } from "@noldova/checkpoints.protocol";
   *
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = ReleaseFolderRequest.fromJson({ folder: folderJson });
   * console.log(request.folder.identity);
   * ```
   */
  public static fromJson(value: unknown): ReleaseFolderRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderReference, ReleaseFolderRequest } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new ReleaseFolderRequest(folder);
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A request to delete all of the checkpoints kept under an identity, without the folder's path, the `checkpoints.deleteStorage`
 * method. The folder itself is never read or changed.
 */
export declare class DeleteStorageRequest {
  /**
   * The method's name, `"checkpoints.deleteStorage"`.
   */
  public static readonly method: string;

  /**
   * The identity whose checkpoints to delete, as `checkpoints.storage` lists it.
   */
  public readonly identity: string;

  /**
   * @param identity The identity whose checkpoints to delete, as `checkpoints.storage` lists it.
   * @throws {InvalidIdentityException} When the identity isn't one a folder can have.
   * @example
   * ```ts
   * import { DeleteStorageRequest } from "@noldova/checkpoints.protocol";
   *
   * const request = new DeleteStorageRequest("project-1");
   * console.log(DeleteStorageRequest.method, request.identity);
   * ```
   */
  public constructor(identity: string);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} When the value isn't a request's wire form.
   * @throws {InvalidIdentityException} When the identity isn't one a folder can have.
   * @example
   * ```ts
   * import { DeleteStorageRequest } from "@noldova/checkpoints.protocol";
   *
   * const request = DeleteStorageRequest.fromJson({ identity: "project-1" });
   * console.log(request.identity);
   * ```
   */
  public static fromJson(value: unknown): DeleteStorageRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { DeleteStorageRequest } from "@noldova/checkpoints.protocol";
   *
   * const request = new DeleteStorageRequest("project-1");
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What a delete did, the answer to `checkpoints.deleteFolder` and `checkpoints.deleteStorage`.
 */
export declare class DeleteFolderResult {
  /**
   * The folders in the restored folder that may be the own `.~…` folder of a stopped restore whose record can't be read, with what it
   * had moved aside still in them, when the delete gave up that restore; empty when there are none. The wire form holds the field
   * only when it isn't empty.
   */
  public readonly leftFolders: readonly string[];

  /**
   * The folders a stopped restore left in the restored folder for what it had moved aside and could not put in its place, and the
   * files in each, when the delete ended or gave up that restore; empty when there are none. The restored folder itself is one of them,
   * as `.`, when files stay in it where nothing was before the restore ({@link FilesNotPutBack.folder}). The wire form holds
   * the field only when it isn't empty.
   */
  public readonly notPutBack: readonly FilesNotPutBack[];

  /**
   * How the delete ended.
   */
  public readonly outcome: DeleteFolderOutcome;

  /**
   * @param outcome How the delete ended.
   * @param notPutBack The folders a stopped restore left for what it couldn't put in its place, and `.` for files that stay in the restored
   * folder itself, none by default.
   * @param leftFolders The folders that may be the own one of a stopped restore whose record can't be read, none by default.
   * @example
   * ```ts
   * import { DeleteFolderOutcome, DeleteFolderResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new DeleteFolderResult(DeleteFolderOutcome.Deleted);
   * console.log(result.outcome.value);
   * ```
   */
  public constructor(outcome: DeleteFolderOutcome, notPutBack?: readonly FilesNotPutBack[], leftFolders?: readonly string[]);

  /**
   * Reads a result from its wire form.
   *
   * @param value The wire form.
   * @returns The result.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a result: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { DeleteFolderResult } from "@noldova/checkpoints.protocol";
   *
   * const result = DeleteFolderResult.fromJson({ outcome: "HeldUp" });
   * console.log(result.outcome.value);
   * ```
   */
  public static fromJson(value: unknown): DeleteFolderResult;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { DeleteFolderOutcome, DeleteFolderResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new DeleteFolderResult(DeleteFolderOutcome.Deleted);
   * console.log(JSON.stringify(result.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * A folder a restore made in the restored folder for what it couldn't put in its place, and the files in it; or the restored folder itself,
 * and the files that stay there after the restore was undone, at paths that held nothing before it. Another program saved such a file
 * meanwhile, or it is a copy of the restore's own that was cut off, by a stop or because its writing failed, and that holds only a part
 * of the checkpoint's file: nothing tells the two apart, so don't say that another program saved it.
 */
export declare class FilesNotPutBack {
  /**
   * The folder's path, relative to the restored folder: `Files not put back`, or that with a number when the name was taken. It is `.` for
   * the restored folder itself: the restore left those files where they are, and nothing is to be put back for them.
   */
  public readonly folder: string;

  /**
   * The files and links in the folder, each by the path it had in the restored folder, with `/` between its names, in order of
   * their names. It is empty when the module can't list the folder.
   */
  public readonly paths: readonly string[];

  /**
   * @param folder The folder's path, relative to the restored folder, or `.` for that folder itself.
   * @param paths The path each file or link in it had, or has when the folder is `.`, relative to the restored folder.
   * @throws {ProtocolException} Thrown synchronously when a path isn't one inside a folder.
   * @example
   * ```ts
   * import { FilesNotPutBack } from "@noldova/checkpoints.protocol";
   *
   * const kept = new FilesNotPutBack("Files not put back", ["menu.html"]);
   * console.log(kept.folder, kept.paths);
   * ```
   */
  public constructor(folder: string, paths: readonly string[]);

  /**
   * Reads a folder from its wire form.
   *
   * @param value The wire form.
   * @returns The folder.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of the folder: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { FilesNotPutBack } from "@noldova/checkpoints.protocol";
   *
   * const kept = FilesNotPutBack.fromJson({ folder: "Files not put back", paths: ["menu.html"] });
   * console.log(kept.paths);
   * ```
   */
  public static fromJson(value: unknown): FilesNotPutBack;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FilesNotPutBack } from "@noldova/checkpoints.protocol";
   *
   * const kept = new FilesNotPutBack("Files not put back", ["menu.html"]);
   * console.log(JSON.stringify(kept.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The payload of `checkpoints.filesNotPutBack`, raised when a restore ends, in its own call or in a later operation that finishes or
 * undoes it, and it left something it couldn't put in its place. A restore that ends in its own call gives the same in
 * {@link RestoreResult.notPutBack}. After a crash or a cleanup that couldn't finish, a folder can be named again. A runtime part, which
 * events don't reach, is told the same through {@link CheckpointsService.onFilesNotPutBack}.
 */
export declare class FilesNotPutBackEvent {
  /**
   * The event's name, `"checkpoints.filesNotPutBack"`.
   */
  public static readonly event: string;

  /**
   * The folder's identity.
   */
  public readonly identity: string;

  /**
   * The folders the restore made for what it couldn't put in its place, and the files in each. The restored folder itself is one of them,
   * as `.`, when files stay in it where nothing was before the restore ({@link FilesNotPutBack.folder}).
   */
  public readonly notPutBack: readonly FilesNotPutBack[];

  /**
   * @param identity The folder's identity, 1 to 64 lower-case letters, digits or hyphens.
   * @param notPutBack The folders the restore made for what it couldn't put in its place, and `.` for files that stay in the restored
   * folder itself.
   * @throws {ProtocolException} Thrown synchronously when the identity isn't one.
   * @example
   * ```ts
   * import { FilesNotPutBack, FilesNotPutBackEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new FilesNotPutBackEvent("project-1", [new FilesNotPutBack("Files not put back", ["menu.html"])]);
   * console.log(FilesNotPutBackEvent.event, event.notPutBack.length);
   * ```
   */
  public constructor(identity: string, notPutBack: readonly FilesNotPutBack[]);

  /**
   * Reads an event from its wire form.
   *
   * @param value The wire form.
   * @returns The event.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of the event: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { FilesNotPutBackEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = FilesNotPutBackEvent.fromJson({ identity: "project-1", notPutBack: [{ folder: "Files not put back", paths: ["menu.html"] }] });
   * console.log(event.notPutBack);
   * ```
   */
  public static fromJson(value: unknown): FilesNotPutBackEvent;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FilesNotPutBack, FilesNotPutBackEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new FilesNotPutBackEvent("project-1", [new FilesNotPutBack("Files not put back", ["menu.html"])]);
   * console.log(JSON.stringify(event.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * How finishing a stopped restore ended.
 */
export declare class FinishRestoreOutcome {
  /**
   * Every file is in its place, restored or as before, but the restore's own folder can't be removed yet, so the restore still waits.
   * The result's one path is that folder.
   */
  public static readonly CleanupHeldUp: FinishRestoreOutcome;

  /**
   * The folder isn't at its path: it was moved or deleted, or its drive isn't connected. Nothing changed, and the restore waits.
   */
  public static readonly FolderMissing: FinishRestoreOutcome;

  /**
   * The restore could be neither finished nor undone, for example while another program holds a file open. The result's paths are
   * those in the way, and the restore waits. With no path, the module couldn't look the folder up, for example after a disk error.
   */
  public static readonly HeldUp: FinishRestoreOutcome;

  /**
   * No restore of the folder had stopped, so there was nothing to do.
   */
  public static readonly NoRestore: FinishRestoreOutcome;

  /**
   * Another folder is at the path than the one the restore was changing. Nothing changed, and the restore waits.
   */
  public static readonly OtherFolder: FinishRestoreOutcome;

  /**
   * The module can't read its record of the restore, or the list of the folder's files it compares with, so it can't finish or undo it.
   * Nothing changed.
   */
  public static readonly RecordUnreadable: FinishRestoreOutcome;

  /**
   * The restore finished: every file is as its checkpoint has it, but for what other programs changed since.
   */
  public static readonly Restored: FinishRestoreOutcome;

  /**
   * The restore was undone: every path it had changed is as it was before it, or a file stays there, in two cases: another program
   * saved or changed it since, or it is a copy of the restore's own that was cut off and couldn't be taken away, or that nothing tells
   * from a file another program changed. The result's `notPutBack` names the earlier file, kept in a folder beside it, or, where nothing
   * was before the restore, the file that stays, in `.`.
   */
  public static readonly RolledBack: FinishRestoreOutcome;

  /**
   * The outcome's wire value.
   */
  public readonly value: string;

  private constructor();

  /**
   * Reads an outcome from its wire value.
   *
   * @param value The wire value.
   * @returns The outcome.
   * @throws {ProtocolException} Thrown synchronously when the value names no outcome.
   * @example
   * ```ts
   * import { FinishRestoreOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(FinishRestoreOutcome.fromJson("Restored") === FinishRestoreOutcome.Restored);
   * ```
   */
  public static fromJson(value: unknown): FinishRestoreOutcome;

  /**
   * @returns The outcome's wire value.
   * @example
   * ```ts
   * import { FinishRestoreOutcome } from "@noldova/checkpoints.protocol";
   *
   * console.log(FinishRestoreOutcome.HeldUp.toJson());
   * ```
   */
  public toJson(): string;
}

/**
 * A request to finish or undo a restore of a folder that stopped partway, the `checkpoints.finishRestore` method.
 */
export declare class FinishRestoreRequest {
  /**
   * The method's name, `"checkpoints.finishRestore"`.
   */
  public static readonly method: string;

  /**
   * The folder whose restore to finish, at the path it has now.
   */
  public readonly folder: FolderReference;

  /**
   * @param folder The folder whose restore to finish, at the path it has now.
   * @example
   * ```ts
   * import { FolderReference, FinishRestoreRequest } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new FinishRestoreRequest(folder);
   * console.log(FinishRestoreRequest.method);
   * ```
   */
  public constructor(folder: FolderReference);

  /**
   * Reads a request from its wire form.
   *
   * @param value The wire form.
   * @returns The request.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a request: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { FinishRestoreRequest } from "@noldova/checkpoints.protocol";
   *
   * const folderJson = { identity: "project-1", path: "/work/project" };
   * const request = FinishRestoreRequest.fromJson({ folder: folderJson });
   * console.log(request.folder.identity);
   * ```
   */
  public static fromJson(value: unknown): FinishRestoreRequest;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FolderReference, FinishRestoreRequest } from "@noldova/checkpoints.protocol";
   *
   * const folder = new FolderReference("project-1", "/work/project");
   * const request = new FinishRestoreRequest(folder);
   * console.log(JSON.stringify(request.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * What finishing a stopped restore did, the answer to `checkpoints.finishRestore`.
 */
export declare class FinishRestoreResult {
  /**
   * The folders the restore made for what it couldn't put in its place, and the files in each; empty when there are none. The restored
   * folder itself is one of them, as `.`, when files stay in it where nothing was before the restore ({@link FilesNotPutBack.folder}).
   */
  public readonly notPutBack: readonly FilesNotPutBack[];

  /**
   * How it ended.
   */
  public readonly outcome: FinishRestoreOutcome;

  /**
   * The paths in the way, relative to the folder, when the outcome is {@link FinishRestoreOutcome.HeldUp}, or the restore's own
   * folder when it is {@link FinishRestoreOutcome.CleanupHeldUp}; otherwise empty.
   */
  public readonly paths: readonly string[];

  /**
   * @param outcome How it ended.
   * @param paths The paths in the way, relative to the folder.
   * @param notPutBack The folders the restore made for what it couldn't put in its place, and `.` for files that stay in the restored
   * folder itself.
   * @throws {ProtocolException} Thrown synchronously when a path isn't one inside a folder.
   * @example
   * ```ts
   * import { FinishRestoreOutcome, FinishRestoreResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new FinishRestoreResult(FinishRestoreOutcome.HeldUp, ["menu.html"], []);
   * console.log(result.outcome.value, result.paths);
   * ```
   */
  public constructor(outcome: FinishRestoreOutcome, paths: readonly string[], notPutBack: readonly FilesNotPutBack[]);

  /**
   * Reads a result from its wire form.
   *
   * @param value The wire form.
   * @returns The result.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of a result: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { FinishRestoreResult } from "@noldova/checkpoints.protocol";
   *
   * const result = FinishRestoreResult.fromJson({ outcome: "Restored", paths: [], notPutBack: [] });
   * console.log(result.outcome.value);
   * ```
   */
  public static fromJson(value: unknown): FinishRestoreResult;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { FinishRestoreOutcome, FinishRestoreResult } from "@noldova/checkpoints.protocol";
   *
   * const result = new FinishRestoreResult(FinishRestoreOutcome.Restored, [], []);
   * console.log(JSON.stringify(result.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The payload of `checkpoints.restored`, raised when a restore finishes, including one resumed from its journal.
 */
export declare class RestoredEvent {
  /**
   * The event's name, `"checkpoints.restored"`.
   */
  public static readonly event: string;

  /**
   * The id of the checkpoint taken before the restore.
   */
  public readonly before: string;

  /**
   * The id of the checkpoint restored.
   */
  public readonly checkpoint: string;

  /**
   * The folder's identity.
   */
  public readonly identity: string;

  /**
   * @param identity The folder's identity, 1 to 64 lower-case letters, digits or hyphens.
   * @param checkpoint The id of the checkpoint restored.
   * @param before The id of the checkpoint taken before the restore.
   * @throws {ProtocolException} Thrown synchronously when the identity or an id isn't one.
   * @example
   * ```ts
   * import { RestoredEvent } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const other = "01928f6e-7a3c-7c4d-8e5f-0a1b2c3d4e5f";
   * const event = new RestoredEvent("project-1", id, other);
   * console.log(RestoredEvent.event);
   * ```
   */
  public constructor(identity: string, checkpoint: string, before: string);

  /**
   * Reads an event from its wire form.
   *
   * @param value The wire form.
   * @returns The event.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of the event: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { RestoredEvent } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const other = "01928f6e-7a3c-7c4d-8e5f-0a1b2c3d4e5f";
   * const event = RestoredEvent.fromJson({ identity: "project-1", checkpoint: id, before: other });
   * console.log(event.before);
   * ```
   */
  public static fromJson(value: unknown): RestoredEvent;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { RestoredEvent } from "@noldova/checkpoints.protocol";
   *
   * const id = "01928f6e-7a3b-7c4d-8e5f-0a1b2c3d4e5f";
   * const other = "01928f6e-7a3c-7c4d-8e5f-0a1b2c3d4e5f";
   * const event = new RestoredEvent("project-1", id, other);
   * console.log(JSON.stringify(event.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The payload of `checkpoints.capturePaused`, raised when a capture took no checkpoint for want of space on the store's volume;
 * the module also posts a `checkpoints.lowDiskSpace` notification, until a capture has the space.
 */
export declare class CapturePausedEvent {
  /**
   * The event's name, `"checkpoints.capturePaused"`.
   */
  public static readonly event: string;

  /**
   * The folder's identity.
   */
  public readonly identity: string;

  /**
   * The bytes free on the store's volume for the module.
   */
  public readonly spaceFree: number;

  /**
   * The bytes the checkpoint needed free.
   */
  public readonly spaceNeeded: number;

  /**
   * @param identity The folder's identity, 1 to 64 lower-case letters, digits or hyphens.
   * @param spaceFree The bytes free.
   * @param spaceNeeded The bytes needed.
   * @throws {ProtocolException} Thrown synchronously when the identity isn't one, or a size isn't a whole number of bytes.
   * @example
   * ```ts
   * import { CapturePausedEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new CapturePausedEvent("project-1", 1_073_741_824, 3_221_225_472);
   * console.log(event.spaceNeeded);
   * ```
   */
  public constructor(identity: string, spaceFree: number, spaceNeeded: number);

  /**
   * Reads an event from its wire form.
   *
   * @param value The wire form.
   * @returns The event.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of the event: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { CapturePausedEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = CapturePausedEvent.fromJson({ identity: "project-1", spaceFree: 0, spaceNeeded: 2_147_483_648 });
   * console.log(event.spaceFree);
   * ```
   */
  public static fromJson(value: unknown): CapturePausedEvent;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CapturePausedEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new CapturePausedEvent("project-1", 1_073_741_824, 3_221_225_472);
   * console.log(JSON.stringify(event.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The payload of `checkpoints.captureResumed`, raised by the first capture that has the space after captures of the folder were
 * paused, which also dismisses the `checkpoints.lowDiskSpace` notification.
 */
export declare class CaptureResumedEvent {
  /**
   * The event's name, `"checkpoints.captureResumed"`.
   */
  public static readonly event: string;

  /**
   * The folder's identity.
   */
  public readonly identity: string;

  /**
   * @param identity The folder's identity, 1 to 64 lower-case letters, digits or hyphens.
   * @throws {ProtocolException} Thrown synchronously when the identity isn't one.
   * @example
   * ```ts
   * import { CaptureResumedEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new CaptureResumedEvent("project-1");
   * console.log(event.identity);
   * ```
   */
  public constructor(identity: string);

  /**
   * Reads an event from its wire form.
   *
   * @param value The wire form.
   * @returns The event.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of the event: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { CaptureResumedEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = CaptureResumedEvent.fromJson({ identity: "project-1" });
   * console.log(event.identity);
   * ```
   */
  public static fromJson(value: unknown): CaptureResumedEvent;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { CaptureResumedEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new CaptureResumedEvent("project-1");
   * console.log(JSON.stringify(event.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The payload of `checkpoints.restoreHeldUp`, raised when an interrupted restore couldn't be rolled back because the system wouldn't
 * let the module change some paths; the folder's captures and restores are held up until a later rollback finishes.
 */
export declare class RestoreHeldUpEvent {
  /**
   * The event's name, `"checkpoints.restoreHeldUp"`.
   */
  public static readonly event: string;

  /**
   * The folder's identity.
   */
  public readonly identity: string;

  /**
   * The paths the module couldn't change, relative to the folder, with `/` between their names.
   * It is empty while the folder is gone or is another one, and when the restore's journal can't be read.
   */
  public readonly paths: readonly string[];

  /**
   * @param identity The folder's identity, 1 to 64 lower-case letters, digits or hyphens.
   * @param paths The paths the module couldn't change.
   * @throws {ProtocolException} Thrown synchronously when the identity isn't one, or a path isn't relative to the folder.
   * @example
   * ```ts
   * import { RestoreHeldUpEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new RestoreHeldUpEvent("project-1", ["db/locked.sqlite"]);
   * console.log(event.paths);
   * ```
   */
  public constructor(identity: string, paths: readonly string[]);

  /**
   * Reads an event from its wire form.
   *
   * @param value The wire form.
   * @returns The event.
   * @throws {JsonException} Thrown synchronously when the value isn't the wire form of the event: it isn't an object, or a field is missing, of the wrong type or not one the model has.
   * @throws {ProtocolException} Thrown synchronously when the wire form holds a value the model refuses.
   * @example
   * ```ts
   * import { RestoreHeldUpEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = RestoreHeldUpEvent.fromJson({ identity: "project-1", paths: [] });
   * console.log(event.paths.length);
   * ```
   */
  public static fromJson(value: unknown): RestoreHeldUpEvent;

  /**
   * @returns The wire form.
   * @example
   * ```ts
   * import { RestoreHeldUpEvent } from "@noldova/checkpoints.protocol";
   *
   * const event = new RestoreHeldUpEvent("project-1", ["db/locked.sqlite"]);
   * console.log(JSON.stringify(event.toJson()));
   * ```
   */
  public toJson(): JsonObject;
}

/**
 * The names a module uses to find the checkpoints service: its name, and the key of the brand every instance carries.
 */
export declare class CheckpointsNames {
  /**
   * The name the runtime part publishes the service under, `checkpoints.service`.
   *
   * @example
   * ```ts
   * import { CheckpointsNames, CheckpointsService } from "@noldova/checkpoints.protocol";
   * import type { IRuntimePartContext } from "@noldova/desktop.runtime";
   *
   * export function findCheckpoints(context: IRuntimePartContext): CheckpointsService | null {
   *   return context.findService(CheckpointsNames.service, t => CheckpointsService.is(t));
   * }
   * ```
   */
  public static readonly service: string;

  /**
   * The key of the service's brand, `Symbol.for("noldova.checkpoints.service.v1")`, which every copy of this protocol shares; its
   * version changes only with a change to the service that breaks its callers.
   */
  public static readonly serviceBrand: unique symbol;
}

/**
 * The checkpoints service, which the runtime part publishes as `checkpoints.service` for other runtime parts, and with which it
 * answers the `checkpoints.*` methods. Each folder's operations run one at a time; a request that arrives during one waits for it.
 * Each first finishes or undoes any restore of the folder that was interrupted; while that can't finish, the folder's captures and
 * restores are refused with the outcome `HeldUp`. So are they when the module can't find out whether a restore holds the folder, as the
 * lookup of the folder or of the restores that stopped in it fails; an error in reading the store or the folder's files is thrown.
 *
 * Each call takes an optional signal, such as its request's. A call whose signal aborts while it waits never runs; one that runs
 * stops before its next file or Git command, ends the Git commands it started, and rejects with the signal's reason once they have
 * exited, and the folder's next call runs. A capture so stopped leaves no checkpoint and the folder's index as it was. A restore
 * stops so only until it starts writing its journal; from then on it runs to its end. The recovery of an interrupted restore that a
 * call starts with always runs to its end.
 *
 * It is abstract: the runtime part publishes the module's own instance under {@link CheckpointsNames.service}. A module that lists
 * `checkpoints` among its dependencies or its optional ones finds it with `findService` and {@link CheckpointsService.is}, which
 * takes the instance by its brand, so it holds when the app has two copies of this protocol, as it does whenever the module's pin
 * of the protocol and the other module's differ. `getService` with this class checks with `instanceof`, which refuses an instance
 * that another copy of the protocol made.
 *
 * @example
 * ```ts
 * import { CaptureRequest, CheckpointsNames, CheckpointsService, FolderReference } from "@noldova/checkpoints.protocol";
 * import type { IRuntimePartContext } from "@noldova/desktop.runtime";
 *
 * export async function captureAsync(context: IRuntimePartContext): Promise<void> {
 *   const checkpoints = context.findService(CheckpointsNames.service, t => CheckpointsService.is(t));
 *   if (Object.isNull(checkpoints))
 *     return;
 *   const result = await checkpoints.captureAsync(new CaptureRequest(new FolderReference("project-1", "/work/project"), "Turn 3"));
 *   console.log(result.outcome.value);
 * }
 * ```
 */
export declare abstract class CheckpointsService {
  /**
   * The brand that {@link CheckpointsService.is} looks for, under {@link CheckpointsNames.serviceBrand}; every instance has it.
   */
  public readonly [CheckpointsNames.serviceBrand]: true;

  /**
   * Tells whether a value is the checkpoints service, by its brand rather than by `instanceof`, so it takes an instance that another
   * copy of this protocol made.
   *
   * @param value Any value, such as what `findService` passes its guard.
   * @returns `true` when the value is an object whose {@link CheckpointsNames.serviceBrand} is `true`.
   * @example
   * ```ts
   * import { CheckpointsNames, CheckpointsService } from "@noldova/checkpoints.protocol";
   * import type { IRuntimePartContext } from "@noldova/desktop.runtime";
   *
   * export function findCheckpoints(context: IRuntimePartContext): CheckpointsService | null {
   *   return context.findService(CheckpointsNames.service, t => CheckpointsService.is(t));
   * }
   * ```
   */
  public static is(value: unknown): value is CheckpointsService;

  /**
   * Takes a checkpoint of a folder: every file, link and folder in it but each `.git`, or, while the setting
   * `checkpoints.followIgnoreFiles` is on, only those its `.gitignore` files don't ignore, matched as Git matches them. The checkpoint's
   * `mode` says which. It needs, on the store's volume, 2 GiB free beyond the size of the new and changed files it adds, before it streams
   * and while it does; one without the space takes no checkpoint, posts the folder's `checkpoints.lowDiskSpace` notification and raises
   * `checkpoints.capturePaused`, and the folder's next capture that is taken dismisses the notification and raises
   * `checkpoints.captureResumed`. It leaves out each file over 10 MiB, listing it as `TooLarge`, and takes no checkpoint when the new and
   * changed files come to over 1 GiB. With the request's `asOf`, it keeps each file changed at or after that time, less two seconds, as the
   * folder's last checkpoint had it, and leaves out one that checkpoint didn't hold, or one over 10 MiB now, so an app can take a turn's
   * checkpoint after the turn has started, without holding the turn. With the request's `paths`, it reads only those paths and keeps every
   * other path as the folder's last checkpoint had it, but for a file or link that became a folder in which the capture kept something,
   * which it drops, and the size of the new and changed files, for the limit and the free space, counts only what it reads, so a capture
   * of a few files succeeds in a folder too large to capture whole.
   *
   * @param request The folder, the label to attach, the time the turn started, if any, and the paths to read, if limited.
   * @param signal Stops the call; none by default.
   * @returns The checkpoint taken; or the outcome `LowDiskSpace`, with the space free and the space needed in bytes, `TooLarge`,
   *   with the size of the new and changed files and its limit, `FolderMissing` when the folder's path is missing, `GitUnavailable`
   *   when the capture failed and the module's Git doesn't start, or `HeldUp` while an interrupted restore of the folder can't finish, or
   *   the module can't find out whether one holds the folder.
   * @throws {GitException} When a Git command fails though Git starts; no checkpoint is left.
   * @throws {StoreException} When the folder's store holds a file the module can't read.
   * @throws {Error} When the system refuses the module a step of its own, such as reading the folder itself (EACCES), writing its
   *   store (ENOSPC) or finishing an interrupted restore of the folder; a path the capture can't read is listed in the checkpoint instead.
   * @example
   * ```ts
   * import { CaptureRequest, FolderReference, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function captureAsync(checkpoints: CheckpointsService, signal: AbortSignal): Promise<string | null> {
   *   const result = await checkpoints.captureAsync(new CaptureRequest(new FolderReference("project-1", "/work/project"), "Turn 3"), signal);
   *   return result.checkpoint?.id ?? null;
   * }
   * ```
   */
  public abstract captureAsync(request: CaptureRequest, signal?: AbortSignal): Promise<CaptureResult>;

  /**
   * Compares one of a folder's checkpoints with another, or with the folder now, which it walks in the checkpoint's own mode. A path
   * either side's rules ignore is on neither side, a `.git` never is, and a path the module couldn't read on either side is
   * `Unknown`, never `Deleted`. It writes nothing.
   *
   * @param request The folder, the checkpoint the changes start from, and the one they lead to, or `null` for the folder now.
   * @param signal Stops the call; none by default.
   * @returns The changes, in the byte order of their paths; or the outcome `CheckpointMissing` when either checkpoint is missing,
   *   or `FolderMissing` when the folder now is asked for and its path is missing.
   * @throws {GitException} When a Git command fails.
   * @throws {StoreException} When the folder's store holds a checkpoint the module can't read.
   * @throws {Error} When the system refuses the module a step of its own, such as reading its store, finishing an interrupted restore of the folder, or,
   *   for the folder now, reading the folder itself (EACCES).
   * @example
   * ```ts
   * import { CompareRequest, FolderReference, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function changedPathsAsync(checkpoints: CheckpointsService, from: string): Promise<readonly string[]> {
   *   const result = await checkpoints.compareAsync(new CompareRequest(new FolderReference("project-1", "/work/project"), from, null));
   *   return result.changes.map(t => t.path);
   * }
   * ```
   */
  public abstract compareAsync(request: CompareRequest, signal?: AbortSignal): Promise<CompareResult>;

  /**
   * Deletes all of a folder's checkpoints by removing its store whole, after the folder's earlier calls; a housekeeping pass running
   * on the store is stopped first. It first finishes or undoes a restore of the folder that was interrupted, and while that can't
   * finish it deletes nothing, since the restore's journal is what puts the folder's files right. A crash mid-delete never leaves a
   * half store: the store is moved aside whole before it is removed, once a `storageAsync` reading it has, and what a crash leaves
   * there is removed when the module next starts. The folder's next capture starts a new store. The module stopping stops the call as
   * its signal would, and waits for it.
   *
   * A request that gives up the restore deletes the checkpoints also when the restore can't be finished or undone, once that was
   * tried. What the restore had moved aside goes first into a new folder at the folder's root, which the result names; when that
   * can't be done, nothing is deleted and the answer is `HeldUp`. A folder that isn't at its path, or another one there, isn't
   * touched. When the module can't read its record of the restore, the restore's own `.~…` folder stays where it is, and
   * the result names every folder there that may be it.
   *
   * @param request The folder.
   * @param signal Stops the call until the store is moved aside; none by default.
   * @returns The outcome `Deleted`, also for a folder that has no checkpoints, or `HeldUp` while an interrupted restore of the folder
   *   can't finish and the request doesn't give it up, while what it had moved aside can't be brought to safety, or while
   *   the folder of such a restore can't be looked up.
   * @throws {Error} When the system refuses to move the store aside, after trying for about 5 s while it holds a file; the store is
   *   left whole.
   * @example
   * ```ts
   * import { DeleteFolderRequest, FolderReference, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function forgetAsync(checkpoints: CheckpointsService): Promise<string> {
   *   const result = await checkpoints.deleteFolderAsync(new DeleteFolderRequest(new FolderReference("project-1", "/work/project")));
   *   return result.outcome.value;
   * }
   * ```
   */
  public abstract deleteFolderAsync(request: DeleteFolderRequest, signal?: AbortSignal): Promise<DeleteFolderResult>;

  /**
   * Deletes all of the checkpoints kept under an identity, as `deleteFolderAsync` does, but without the folder's path and without
   * reading or changing the folder. It never finishes or undoes an interrupted restore: while the store records one that had begun to
   * change the folder, or whose record can't be read, it deletes nothing, since only that store can put the folder's files right.
   *
   * @param request The identity, as `storageAsync` lists it.
   * @param signal Stops the call until the store is moved aside; none by default.
   * @returns The outcome `Deleted`, also for an identity that has no checkpoints, or `HeldUp` while an interrupted restore needs them.
   * @throws {Error} When the system refuses to move the store aside, after trying for about 5 s while it holds a file; the store is
   *   left whole.
   * @example
   * ```ts
   * import { DeleteStorageRequest, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function freeAsync(checkpoints: CheckpointsService): Promise<string> {
   *   const result = await checkpoints.deleteStorageAsync(new DeleteStorageRequest("project-1"));
   *   return result.outcome.value;
   * }
   * ```
   */
  public abstract deleteStorageAsync(request: DeleteStorageRequest, signal?: AbortSignal): Promise<DeleteFolderResult>;

  /**
   * Finishes a restore of the folder that stopped partway, for example when the computer lost power, or undoes it when it can't be
   * finished. Every call that needs the folder does the same first; this one is for an app that wants to do it on purpose and to
   * tell the person how it ended. It never changes a folder that isn't the one the restore was changing. What the restore couldn't
   * put in its place is in the result; `checkpoints.filesNotPutBack`, `checkpoints.restored` and `checkpoints.restoreHeldUp` are
   * raised as for any other call.
   *
   * @param request The folder, at the path it has now.
   * @param signal Stops the call until it starts; none by default.
   * @returns How it ended, the paths in the way, and what couldn't be put in its place; `HeldUp` with no path when the folder can't be
   *   looked up.
   * @throws {Error} When the system refuses the module a step of its own, such as reading its store.
   * @example
   * ```ts
   * import { FinishRestoreRequest, FolderReference, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function finishAsync(checkpoints: CheckpointsService): Promise<string> {
   *   const result = await checkpoints.finishRestoreAsync(new FinishRestoreRequest(new FolderReference("project-1", "/work/project")));
   *   return result.outcome.value;
   * }
   * ```
   */
  public abstract finishRestoreAsync(request: FinishRestoreRequest, signal?: AbortSignal): Promise<FinishRestoreResult>;

  /**
   * Lists a folder's checkpoints.
   *
   * @param request The folder.
   * @param signal Stops the call; none by default.
   * @returns The folder's checkpoints, newest first; none for a folder never captured.
   * @throws {GitException} When a Git command fails.
   * @throws {StoreException} When the folder's store holds a checkpoint the module can't read.
   * @throws {Error} When the system refuses the module a step of its own, such as reading its store or finishing an interrupted restore of the folder.
   * @example
   * ```ts
   * import { FolderReference, ListRequest, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function newestAsync(checkpoints: CheckpointsService): Promise<string | null> {
   *   const list = await checkpoints.listAsync(new ListRequest(new FolderReference("project-1", "/work/project")));
   *   return list.checkpoints[0]?.id ?? null;
   * }
   * ```
   */
  public abstract listAsync(request: ListRequest, signal?: AbortSignal): Promise<CheckpointList>;

  /**
   * Listens for what restores couldn't put in its place, as `checkpoints.filesNotPutBack` tells it, for a runtime part, which that
   * event doesn't reach. A restore that ends in its own call tells it, and so does each call that finishes or undoes one that stopped.
   * The restore ends without waiting for the listener. While there is a listener, the module keeps a note of the names until every
   * listener took them: one that fails, which is logged, is told again at the folder's next call and once another is added, and
   * after the app stopped, all are told again once they are added, as when the app starts. So a listener can be told the same folder more than once.
   *
   * @param listener Told of each such restore, for every folder. It took the names once what it returns is fulfilled.
   * @returns Takes the listener away.
   * @example
   * ```ts
   * import type { CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export function follow(checkpoints: CheckpointsService, storeAsync: (identity: string, folders: readonly string[]) => Promise<void>): () => void {
   *   return checkpoints.onFilesNotPutBack(t => storeAsync(t.identity, t.notPutBack.map(u => u.folder)));
   * }
   * ```
   */
  public abstract onFilesNotPutBack(listener: (event: FilesNotPutBackEvent) => void | Promise<void>): () => void;

  /**
   * Plans a restore of one of a folder's checkpoints over the folder now, which it walks in the checkpoint's own mode: each path the
   * restore writes, replaces or deletes, with its side now and in the checkpoint, and each path that stays as it is, with its reason:
   * a `.git` or another name for one, a folder that holds a `.git` at any depth or one above it, a path either side's rules ignore,
   * one either side couldn't read, or a link this system won't let the module create. It writes nothing to the folder.
   *
   * @param request The folder and the checkpoint to restore.
   * @param signal Stops the call; none by default.
   * @returns The plan, with the state of the folder it was planned on; or the outcome `HeldUp` while a restore holds the folder,
   *   or the module can't find out whether one does, `CheckpointMissing` when the checkpoint is missing, or `FolderMissing` when the
   *   folder's path is missing.
   * @throws {GitException} When a Git command fails.
   * @throws {StoreException} When the folder's store holds a checkpoint the module can't read.
   * @throws {Error} When the system refuses the module a step of its own, such as reading its store, finishing an interrupted restore of the folder or
   *   reading the folder itself (EACCES).
   * @example
   * ```ts
   * import { FolderReference, PreviewRequest, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function stepCountAsync(checkpoints: CheckpointsService, checkpoint: string): Promise<number> {
   *   const result = await checkpoints.previewRestoreAsync(new PreviewRequest(new FolderReference("project-1", "/work/project"), checkpoint, ["src"]));
   *   return result.plan?.steps.length ?? 0;
   * }
   * ```
   */
  public abstract previewRestoreAsync(request: PreviewRequest, signal?: AbortSignal): Promise<PreviewResult>;

  /**
   * Reads one file of a checkpoint: its content, or its line diff to another checkpoint or to the folder now, cut at the request's
   * limit. A diff to the folder now writes the file's content there into the store as one object no checkpoint names; nothing else
   * is written.
   *
   * @param request The folder, the checkpoint, the path, what to diff against, if anything, and the most bytes to give.
   * @param signal Stops the call; none by default.
   * @returns The content or the diff, with its whole size, so a result shorter than its size is cut; or why there's none.
   * @throws {GitException} When a Git command fails.
   * @throws {StoreException} When the folder's store holds a checkpoint the module can't read.
   * @throws {Error} When the system refuses the module a step of its own, such as reading its store, finishing an interrupted restore of the folder, or,
   *   for the folder now, reading the folder itself (EACCES).
   * @example
   * ```ts
   * import { DiffTarget, FolderReference, ReadRequest, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function diffToNowAsync(checkpoints: CheckpointsService, checkpoint: string): Promise<Uint8Array> {
   *   const request = new ReadRequest(new FolderReference("project-1", "/work/project"), checkpoint, "src/main.ts", new DiffTarget(null), 65536);
   *   return (await checkpoints.readAsync(request)).content;
   * }
   * ```
   */
  public abstract readAsync(request: ReadRequest, signal?: AbortSignal): Promise<ReadResult>;

  /**
   * Lets go of what the module runs for a folder the app no longer uses, after the folder's earlier calls: ends its watch, and
   * with it Git's fsmonitor daemon on macOS and Windows, and stops Git's readers of its store. The folder's checkpoints are kept,
   * and its next whole capture starts a new watch. A watch no call has used for 30 minutes ends the same way without this call.
   *
   * @param request The folder; one the module runs nothing for is let go of at once.
   * @param signal Stops the call while it waits for the folder's earlier calls; none by default.
   * @returns Nothing, once the watch's daemon and the readers have stopped.
   * @example
   * ```ts
   * import { FolderReference, ReleaseFolderRequest, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function closeAsync(checkpoints: CheckpointsService): Promise<void> {
   *   await checkpoints.releaseFolderAsync(new ReleaseFolderRequest(new FolderReference("project-1", "/work/project")));
   * }
   * ```
   */
  public abstract releaseFolderAsync(request: ReleaseFolderRequest, signal?: AbortSignal): Promise<void>;

  /**
   * Restores one of a folder's checkpoints by the plan its preview gave. It plans again and refuses a plan the folder has moved on from,
   * then takes a checkpoint of the folder labelled `Before restore`, limited to the paths the restore may change when it is limited, which
   * undoes the restore. A checkpoint captured with paths restores only those. It stages new content in a folder of its own at the folder's
   * root, moves each file it replaces or deletes aside and compares it with that checkpoint, so a file another program wrote is never lost;
   * it never writes through a link, never changes a `.git`, and never moves, renames or removes a folder that holds one. A restore that
   * fails rolls back; one interrupted is finished or undone when the folder is next opened. While the rollback can't finish either, such as
   * when another program holds a file, part of the folder may stay changed: the outcome is `HeldUp`, and the next call on the folder goes
   * on. It raises `checkpoints.restored` when it finishes, and `checkpoints.restoreHeldUp` when its rollback can't.
   * A file it can't put in its place, since another program changed what is there, goes into a new folder at the folder's root,
   * which the result names, and `checkpoints.filesNotPutBack` too, also when the restore is finished or undone later.
   *
   * @param request The folder and the plan its preview gave.
   * @param signal Stops the call until the restore starts writing its journal; none by default.
   * @returns The outcome, with the checkpoint taken before the restore when it restored or rolled back, and, when it restored, the
   *   checkpoint labelled `Recovered after restore` that keeps what another program changed in a file the restore had moved aside;
   *   or `MovedOn` when the folder no longer matches the plan, `LowDiskSpace`, `TooLarge`, with the size of the new and changed files
   *   and its limit, when the checkpoint taken before the restore would add over 1 GiB, `CheckpointMissing`, `FolderMissing`, or
   *   `HeldUp` also when the module can't find out whether another restore holds the folder.
   * @throws {GitException} When a Git command fails before the restore changes anything.
   * @throws {StoreException} When the folder's store holds a file the module can't read.
   * @throws {Error} When the system refuses the module a step of its own before the restore changes anything, such as reading the
   *   folder itself (EACCES), writing its store (ENOSPC) or finishing an interrupted restore of the folder.
   * @example
   * ```ts
   * import { FolderReference, PreviewRequest, RestoreRequest, type CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function restoreAsync(checkpoints: CheckpointsService, checkpoint: string): Promise<string> {
   *   const folder = new FolderReference("project-1", "/work/project");
   *   const preview = await checkpoints.previewRestoreAsync(new PreviewRequest(folder, checkpoint, null));
   *   if (Object.isNull(preview.plan))
   *     return preview.outcome.value;
   *   return (await checkpoints.restoreAsync(new RestoreRequest(folder, preview.plan))).outcome.value;
   * }
   * ```
   */
  public abstract restoreAsync(request: RestoreRequest, signal?: AbortSignal): Promise<RestoreResult>;

  /**
   * Lists every folder's space used: the sum of the sizes of its store's files, and the path the folder had at its last capture. It
   * reads outside the folders' calls, so it never waits for one; a capture or a housekeeping pass running meanwhile may change the
   * sizes at once. A folder whose store a delete is moving aside is left out, and a delete waits for a call reading it. Space a delete
   * couldn't free yet isn't listed.
   *
   * @param signal Stops the call; none by default.
   * @returns The folders, the largest first; none when no folder was ever captured.
   * @throws {Error} When the system refuses to list the module's stores, or a store's files, other than one that is gone.
   * @example
   * ```ts
   * import type { CheckpointsService } from "@noldova/checkpoints.protocol";
   *
   * export async function usedBytesAsync(checkpoints: CheckpointsService): Promise<number> {
   *   const list = await checkpoints.storageAsync();
   *   return list.folders.reduce((total, t) => total + t.bytes, 0);
   * }
   * ```
   */
  public abstract storageAsync(signal?: AbortSignal): Promise<StorageList>;
}
