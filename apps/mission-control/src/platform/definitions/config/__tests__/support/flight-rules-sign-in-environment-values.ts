/** Made-up values for the three flight-rules sign-in variables. */
export class FlightRulesSignInEnvironmentValues {
  static readonly CLIENT_ID = 'atlassian-client-id';
  static readonly CLIENT_SECRET = 'atlassian-client-secret';
  static readonly LOGIN_SECRET = 'login-secret-that-is-long-enough-to-pass';

  static environment() {
    return {
      FLIGHT_RULES_ATLASSIAN_CLIENT_ID:
        FlightRulesSignInEnvironmentValues.CLIENT_ID,
      FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET:
        FlightRulesSignInEnvironmentValues.CLIENT_SECRET,
      FLIGHT_RULES_LOGIN_SECRET:
        FlightRulesSignInEnvironmentValues.LOGIN_SECRET,
    };
  }
}
