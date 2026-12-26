import { createContext } from 'svelte';

/** Whether the person may connect, change and remove the active workspace's connections. Read `allowed` inside a reactive scope. */
export interface ConnectionManagement {
  readonly allowed: boolean;
}

/** Set by the root layout, so every connection control follows the same permission. */
export const [getConnectionManagement, setConnectionManagement] =
  createContext<ConnectionManagement>();
