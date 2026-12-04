const cents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const wholeOrCents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
});

/** How Settings words dollar amounts. */
export class UsdFormat {
  /** An amount spent, such as “$0.42”. A fraction of a cent reads as “under $0.01”, since the cost is not nothing. */
  static spent(amount: number): string {
    return amount > 0 && amount < 0.01 ? 'under $0.01' : cents.format(amount);
  }

  /** A budget cap, such as “$5” or “$2.50”: cents only when there are some. */
  static cap(amount: number): string {
    return wholeOrCents.format(amount);
  }
}
