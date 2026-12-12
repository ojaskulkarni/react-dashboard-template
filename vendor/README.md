# Vendored dependencies

## space-sdk.tgz — @hatch/space-sdk 0.21.0

`@hatch/space-sdk` is Muse's private TypeScript SDK: it is not
published to npm, so it cannot be installed from a registry. The
project therefore carries its own copy here, and the root
`package.json` references it with a **relative** path:

    "@hatch/space-sdk": "file:./vendor/space-sdk.tgz"

The copy is byte-identical to the SDK the dashboard was built and
tested against — version **0.21.0**, SHA-512 integrity
`sha512-IqIeh+nFdfQha0uKC2l2e9P3u7YLIB2wnEuiaVrTR/kak40+bJenpCmgSMcJhtr7Lx1Ju69HHYFtwPoogTe2Cg==`
(the same integrity recorded in `bun.lock`). Because the reference is
relative and the tarball lives inside the project, `bun install` at
the project root works on any machine with no Hatch runtime paths
involved. To move to a newer SDK, replace this file with the newer
tarball and update the integrity in `bun.lock` (delete `bun.lock`
and re-run `bun install` to regenerate it).

Every other dependency in the root `package.json` — including
`lucide-react` 0.469.0 — is a published npm version and installs
from the public registry as usual.
