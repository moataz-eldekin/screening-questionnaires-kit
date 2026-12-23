import type { AppError } from "./types";

/**
 * Thrown inside a store callback when the change is not allowed. Nothing is saved, and the route sends the
 * error. A check belongs in the callback: before the lock, another request can still change the screening.
 */
export class Refused extends Error {
  constructor(
    readonly error: AppError,
    readonly status = 409,
  ) {
    super(error.message);
  }
}
