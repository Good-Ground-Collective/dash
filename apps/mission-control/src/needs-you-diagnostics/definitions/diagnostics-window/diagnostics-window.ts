/** How many days back the page looks. It is as long as a mention is kept and as long as a failing run counts for a major break. */
export const diagnosticsWindowDays = 7;

export const diagnosticsWindowMilliseconds =
  diagnosticsWindowDays * 24 * 60 * 60 * 1000;
