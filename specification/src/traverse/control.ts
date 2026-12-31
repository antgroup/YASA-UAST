/** Return from an enter handler to skip children but keep the matching exit. */
export const TRAVERSE_SKIP = Symbol("TRAVERSE_SKIP");

/** Return from a handler to end this traversal immediately, including exit handlers. */
export const TRAVERSE_STOP = Symbol("TRAVERSE_STOP");
