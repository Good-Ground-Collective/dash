import type { ThemePreference } from '#lib/theme/theme-preference-reader.ts';

declare global {
  namespace App {
    interface PageState {
      /** Set when Studio was opened from the question stack, which Back brings back. */
      fromQuestions?: boolean;
      /** Set when the entry before Studio is the home page, so moving on after Send steps back to it. It travels with each Studio the move-on replaces, so a chain of questions still leaves one Home entry. */
      returnsHome?: boolean;
    }
    interface Locals {
      hasSessionCookie: boolean;
      /** What the page renders in. The root layout replaces the request's preference with the viewer's saved one. */
      themePreference: ThemePreference;
    }
  }
}

export {};
