/** What a foreign caller gets when it isn't not-found, and why that leaks and changes nothing. */
export interface Refusal {
  status: number[];
  because: string;
}
