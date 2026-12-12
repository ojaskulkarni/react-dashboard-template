// Stand-ins for the space SDK's client chrome components.
//
// SafeAreaTopScrim paints the mobile safe-area strip in the Muse app
// shell. The standalone host has no shell, so the component renders
// nothing; the dashboard's own layout is unchanged.
export function SafeAreaTopScrim(_props: { backgroundColor?: string }) {
  return null;
}
