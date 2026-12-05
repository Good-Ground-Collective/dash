/** What Dash says about I'm away, so the menu, the phone sheet, Settings and the pill agree. */
export class AwayWording {
  static readonly LABEL = "I'm away";
  static readonly PILL = 'Away';
  static readonly HINT = 'Questions come to Dash, not the terminal';
  static readonly EXPLANATION =
    'Questions from ordinary sessions come to Dash and your phone instead of the terminal. Orchestrators always ask in Dash.';
  static readonly SWITCH_OFF_NOTE =
    'Switch it off at your desk and waiting questions go back to their terminals.';
  static readonly FAILURE =
    "Dash could not change I'm away. It is back to how it was.";
}
