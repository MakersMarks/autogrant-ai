/** Words in a draft: whitespace-separated tokens, so a blank string is zero. */
export const wordCount = (text: string): number =>
  text.trim() ? text.trim().split(/\s+/u).length : 0;
