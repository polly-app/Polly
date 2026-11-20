// A refused design request or batch: `message` is a plain sentence to show. Its own module, so
// the in-memory demo can use it without loading the backend client.

export class DesignError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
