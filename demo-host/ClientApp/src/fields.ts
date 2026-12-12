// Stand-in for the space SDK's actionFields build macro.
//
// In the Muse space, the macro stamps every form input with its
// field identity ({...FIELDS.updateMasterRecord.name}) so the
// Ask/agent bridge can find inputs in the DOM. A plain Vite build has
// no bridge and no macro; this shim returns a self-similar proxy that
// spreads to nothing, so every {...FIELDS.…} spread in App.tsx is a
// harmless no-op and the inputs keep their explicit id/value/onChange
// behavior exactly as in the space copy.
export function actionFields(): any {
  const node: unknown = new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined;
        return node;
      },
      ownKeys() {
        return [];
      },
      getOwnPropertyDescriptor() {
        return { enumerable: true, configurable: true };
      },
    },
  );
  return node;
}
