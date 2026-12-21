export type ParsedLine<T> =
  { success: true; data: T } | { success: false; reason: string };
