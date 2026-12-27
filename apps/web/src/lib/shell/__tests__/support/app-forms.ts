/**
 * SvelteKit's `$app/forms` as unit tests see it: server rendering never enhances a form, so a
 * component that imports it only needs the names to resolve.
 */
class UnenhancedForms {
  static enhance(): void {
    return;
  }
}

export const enhance = UnenhancedForms.enhance;
