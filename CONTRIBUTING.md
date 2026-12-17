# Contributing to tiger-tla

Issues are very welcome; external pull requests are not accepted.

## What to open an issue for

- **Bug reports & TLC mismatches:** include a minimal `.tla` + `.cfg` reproducer, `ttla --version`, and what TLC produces on the same spec.
- **Performance bottlenecks:** attach the local anonymized output of `ttla --perf-report Spec.tla` (zero telemetry, no spec source sent over the network) and a minimal reproducer if shareable.
- **Feature requests & workflow friction:** describe the spec or workflow you're trying to run.

## Pull requests

This repository does not accept unsolicited external pull requests — please open an issue instead so we can discuss the reproducer or use case directly.
