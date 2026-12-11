const GLOBAL_CALLBACK_ACTIONS = new Set([
  "ggen",
  "gregen",
  "grem",
  "gedit",
  "gpub",
  "gcancel",
]);

export function isGlobalCallbackAction(action: string): boolean {
  return GLOBAL_CALLBACK_ACTIONS.has(action);
}
