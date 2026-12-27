# Changelog

All notable changes to this plugin are documented here.

The format is based on Keep a Changelog, and this plugin uses semantic versioning.

## [1.3.0] - 2026-12-27

### Added

- The skills follow the open Agent Skills format, so Codex, Cursor, and other agents can load them. They have not been tested inside those agents. Install them with `npx skills add mohitkale/docker-kubernetes`.
- A portable `plugin.json` in the root folder, next to the Claude Code one.
- `tests/skills.js` checks that each skill uses only open format fields, has no text that only works in Claude Code, and runs when its folder is copied alone.
- The README says which protections are automatic, and in which agent.

### Changed

- Four skills have clearer names, because some agents show only the name: `compose` is now `compose-file`, `manifest` is `k8s-manifest`, `rbac-review` is `k8s-rbac-review`, and `image-review` is `docker-image-review`.
- `/docker-kubernetes:compose`, `/docker-kubernetes:manifest`, and `/docker-kubernetes:rbac-review` still work and start the renamed skills.
- Each skill holds its own files. `bin/image-review.js` moved to `skills/docker-image-review/scripts/image-review.cjs`, and the pod error list moved into `k8s-debug`.
- The long examples in `k8s-manifest` moved to `references/`, so the agent reads only what it needs.
- Claude Code now asks before it runs the image review script, because the rule that allowed it worked only inside the plugin.

## [1.2.0] - 2026-12-27

### Added

- `/docker-kubernetes:image-review` reviews a local image for size, stored secrets, root user, and build leftovers, and explains each fix in plain words.
- It can read a Trivy or Grype JSON report and group the vulnerabilities by package and fix. It asks before it runs a scanner.
- `bin/image-review.js`, a read-only script behind the skill. It shows the names of possible secrets, never their values.

## [1.1.2] - 2026-12-27

### Added

- `manifest` and `manifest-author` now cover Gateway API (`Gateway` and `HTTPRoute`), with rules for choosing between Gateway API and Ingress.
- `k8s-debug` checks `HTTPRoute` and `Gateway` status when traffic does not reach a healthy Service.
- Tests that fail when retired versions or APIs come back into the guidance, and when the two manifests disagree on the version.

### Changed

- New Compose files are named `compose.yaml`. Existing file names are kept.
- The README leads with the marketplace install. The ZIP link no longer needs a version number.
- CI runs on Node.js 24 with current action versions.

### Fixed

- Dockerfile examples use Node.js 24. Node.js 20 reached end of life in April 2026.
- Compose examples use Postgres 18 with its new volume path, `/var/lib/postgresql`. Postgres 18 and later refuse to start with a volume at the old path.
- Redis examples use 8.12.
- Ingress examples no longer assume the `nginx` class. The community ingress-nginx controller was retired in March 2026.
- Service checks use EndpointSlices. The Endpoints API is deprecated since Kubernetes 1.33.
- Exit code 137 is described as SIGKILL, with `OOMKilled` as the check that confirms a memory problem.
- `docker-debug` reads mounts from `.Mounts`, which lists every mount.
- `runtime-check` recommends kubeconform. kubeval is no longer maintained.
- The Compose skill no longer suggests MinIO, whose repository is archived.

## [1.1.1] - 2026-07-28

### Added

- `runtime-check` now reports Docker Desktop Kubernetes state, mode, and version, and recommends enabling or starting the built-in cluster when it is available but inactive.

### Changed

- Reworked the README into a ZIP-first product guide with safe real-world workflows, command examples, and local-testing expectations.

### Fixed

- `smoke-test` now uses an isolated empty kubeconfig and kubectl's local object generator, so invalid or unavailable user kubeconfig files cannot break the offline client check.
- The Next.js Dockerfile example installs development dependencies in the build stage, allowing framework build tooling to run before the standalone runtime image is assembled.
- `k8s-debug` now handles pods that fail before their first process starts: it treats unavailable previous-container logs as expected for `StartError` and uses describe/events for the root cause.
- Manifest examples now apply both required Kubernetes labels consistently across workload selectors, Services, and PodDisruptionBudgets.

## [1.1.0] - 2026-04-30

### Added

- Command `runtime-check`: read-only local capability checker for host Docker, WSL Docker, Compose, `kubectl`, Helm, local cluster tools, and Docker alternatives such as Podman and nerdctl.
- Command `smoke-test`: explicit local smoke runner for Docker build/inspect/cleanup, Compose config, Helm lint/template, and kubectl client dry-run where tools are available.
- Bundled `bin/runtime-check.js` with fixture mode so runtime detection can be tested without Docker Desktop, WSL, `kubectl`, Helm, or a live cluster.
- Bundled `bin/smoke-test.js` with fixture mode for cross-platform Docker/Kubernetes smoke-test coverage.
- Expanded offline test suite from SessionStart-only coverage to manifest parsing, frontmatter checks, hook syntax, bin script syntax, SessionStart detection, PostToolUse Docker/Compose/Kubernetes/Helm simulations, and runtime-check fixture coverage.

### Changed

- `doctor` now reports Docker Compose availability and gives better guidance when Docker Desktop is not allowed.
- `cluster-audit` keeps static Helm review available even when no Kubernetes cluster can be reached.
- `events` no longer claims a strict one-hour filter when the command only returns retained recent events.
- `docker-debug` allows legacy `docker-compose` read-only diagnostics in addition to Compose v2.
- `helm-review` marks `helm lint` and `helm template` as unverified unless the output is actually present.
- `rbac-review` only runs namespace-scoped commands after a namespace is provided or confirmed.

### Fixed

- PostToolUse hook detection now handles Windows `.exe` invocations and Docker Compose failures.
- `smoke-test` kubectl client dry-run no longer requires a reachable cluster API or OpenAPI endpoint.
- `runtime-check` reports the actual kubectl `gitVersion` instead of the YAML section header.
- `rbac-review` no longer suggests `jq`, keeping the workflow within the plugin's allowed tools.

## [1.0.1] - 2026-04-19

### Added

- `PRIVACY.md` with data-handling disclosure for marketplace submission (Claude Code, local hooks, GitHub hosting, Anthropic product terms).

## [1.0.0] - 2026-04-18

### Added

- Initial release.
- Skill `dockerfile`: generate a production-grade Dockerfile.
- Skill `compose`: generate or update a docker-compose.yml.
- Skill `docker-debug`: diagnose Docker build and runtime failures.
- Skill `k8s-debug`: investigate failing Kubernetes pods.
- Skill `manifest`: generate Kubernetes manifests from a description.
- Skill `helm-review`: audit a Helm chart for security and best practices.
- Skill `rbac-review`: audit Kubernetes RBAC for overly broad permissions.
- Agent `container-forensics`: specialized Docker failure diagnosis.
- Agent `pod-forensics`: specialized Kubernetes pod failure diagnosis.
- Agent `manifest-author`: specialized Kubernetes YAML writer.
- Command `doctor`: real toolchain check. Reports Docker daemon status, kubectl version, current cluster context, and non-running pods.
- Hook `session-start`: Node.js detector that inspects cwd for Dockerfile, docker-compose files, Chart.yaml, and k8s, manifests, or charts directories. Injects a one-line context note via `hookSpecificOutput.additionalContext` so Claude knows which skills apply without the user asking.
- Command `events`: snapshot of recent cluster events, sorted newest-first, filtered by namespace and type (Warning by default).
- Hook `post-tool-use`: PostToolUse hook that reacts to `kubectl apply`, `docker build`, `helm install/upgrade`, and similar commands and injects a short follow-up note pointing to the right skill when something looks off.
- Tests: `tests/run.js` with fixture directories under `tests/fixtures/` that invoke the SessionStart hook against synthetic cwds and assert expected output.
- CI: `.github/workflows/validate.yml` runs required-file checks, plugin.json parse, skill/agent/command frontmatter, hook script syntax, em-dash scan, and the hook fixture tests on every push and PR.
- Reference file `reference/pod-error-patterns.md`: lookup catalog of 10+ common pod failures (CrashLoopBackOff, ImagePullBackOff, OOMKilled, Pending, Evicted, etc.) with kubectl output, root causes, and fix commands. Read by `k8s-debug` on-demand only.
- Command `cluster-audit`: opt-in workflow command that chains doctor, events, rbac-review, and helm-review into one combined report. Read-only.
