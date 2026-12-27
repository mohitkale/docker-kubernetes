# Docker and Kubernetes DevKit

Give your AI coding agent a careful, practical DevOps teammate for Docker and Kubernetes work. It is a full plugin for Claude Code, and its skills follow the open Agent Skills format that Codex, Cursor, and other agents read.

Docker and Kubernetes DevKit helps turn the moments that normally send you hunting through logs into a short, evidence-backed conversation: a failing build, a pod that never starts, a Service with no endpoints, a chart that is almost ready to ship, or a manifest that needs to be safe by default.

It is designed to be useful on a laptop with Docker Desktop just as much as in a production-oriented repository. It reads first, explains what it found, and asks before doing anything destructive.

```mermaid
flowchart LR
    A["Your Docker or Kubernetes question"] --> B["Your AI coding agent"]
    B --> C["Docker and Kubernetes DevKit"]
    C --> D["Docker: builds, Compose, containers"]
    C --> E["Kubernetes: pods, events, manifests, RBAC"]
    C --> F["Helm: chart review and rendering"]
    D --> G["Clear diagnosis or safe next step"]
    E --> G
    F --> G
```

## Install

### Claude Code

You need [Claude Code](https://code.claude.com/docs/en/setup). Inside a Claude Code session, run:

```text
/plugin marketplace add mohitkale/docker-kubernetes
/plugin install docker-kubernetes@docker-kubernetes-marketplace
/reload-plugins
```

Then try it. Neither command changes anything on your machine or cluster:

```text
/docker-kubernetes:runtime-check
/docker-kubernetes:doctor
```

Choose the install scope that suits you: **user** for all your projects, **project** to share it with collaborators, or **local** for this repository only. To update later, run `/plugin marketplace update docker-kubernetes-marketplace`, then `/reload-plugins`.

If you want several of my plugins, add the shared marketplace once instead: `/plugin marketplace add mohitkale/claude-plugins`, then `/plugin install docker-kubernetes@mohitkale-plugins`.

### Try it in Claude Code without installing

Download the source and load it for one session. This works the same on macOS, Linux, and Windows:

1. Download [the latest source as a ZIP](https://github.com/mohitkale/docker-kubernetes/archive/refs/heads/main.zip) and extract it.
2. Start Claude Code with the extracted folder:

```bash
claude --plugin-dir ./docker-kubernetes-main
```

If you cloned the repository, run `claude --plugin-dir .` from its root. Only load plugin code from a source you trust.

### Codex, Cursor, and other agents

The skills use the open [Agent Skills](https://agentskills.io) format. Install them with the [`skills`](https://github.com/vercel-labs/skills) command, which needs Node.js 22.20 or later:

```bash
npx skills add mohitkale/docker-kubernetes
```

It asks which skills and which agent you want. To add one skill to Codex, for example:

```bash
npx skills add mohitkale/docker-kubernetes --skill k8s-debug --agent codex
```

Then ask in your own words, such as "why is this pod not starting?" In Codex you can also type `$` and the skill name.

The skills follow the format, and tests check that each one works when its folder is copied alone. They have not been tested inside Codex or Cursor. Commands, subagents, and hooks come only with the Claude Code plugin.

## What you can ask for

| When you say… | DevKit helps by… |
|---|---|
| “Why does this Docker build fail?” | Reading the build context, image metadata, logs, and Dockerfile to identify the root cause. |
| “Add Postgres and Redis locally.” | Creating or improving a safe, health-checked Compose setup. |
| “This pod is not starting.” | Pulling status, describe output, events, and the right logs without changing the cluster. |
| “Make this app deployable.” | Writing production-minded Kubernetes manifests with resource limits, probes, labels, security defaults, and a Gateway API route or Ingress. |
| “Why is this image so big, and is it safe?” | Finding the biggest layers, stored secrets, and vulnerable packages, then explaining each fix in plain words. |
| “Is this Helm chart ready?” | Reviewing chart metadata, templates, RBAC, resources, probes, and image practices. |
| “Is this access too broad?” | Auditing Roles, ClusterRoles, bindings, and service-account permissions for least privilege. |

## A few real-world workflows

### Find a broken container quickly

```text
/docker-kubernetes:docker-debug payments-api
```

Typical response:

```text
Root cause: the container exits because PORT is unset at startup.

Evidence:
- docker inspect shows exit code 1.
- Container logs report: "PORT must be set".

Fix: set PORT=3000 in the runtime environment, then run the image again.
```

### Understand a pod that cannot start

```text
/docker-kubernetes:k8s-debug api-7c4d8b9f5d-xzq4p staging
```

Typical response:

```text
Root cause: the pod cannot start because its configured command does not exist in the image.

Evidence:
- State: StartError
- exec: "/app/serve": stat /app/serve: no such file or directory

Fix: change command/args to match the image ENTRYPOINT and CMD.
```

### Shrink an image and fix what is risky

```text
/docker-kubernetes:docker-image-review catalog:1.4.2
```

You get the biggest layers and a short list of fixes, each with the reason it matters:

```text
Size: 1.13 GB across 5 layers, base image included
Biggest layers:
- 330.0 MB (29%) RUN step: apt-get install, history line 6

Findings:
1. [high] Possible secrets stored in the image: DB_PASSWORD (environment variable)
   Why it matters: Anyone who can pull the image can read these values, even if a later step removes them.
   Fix: Replace the exposed value, then pass it at run time, or use a build secret with RUN --mount=type=secret.
```

The size review needs only Docker. For vulnerabilities, it reads a Trivy or Grype JSON report, or offers to run a scanner you already have. It asks first, because scanners download data or send your package list to a service.

### Start with safer manifests

```text
/docker-kubernetes:k8s-manifest a Node API called catalog with 3 replicas, reachable at catalog.example.com
```

DevKit will use consistent Kubernetes labels, a pinned image tag, resource requests and limits, probes, non-root execution, and a PodDisruptionBudget when appropriate. For external traffic it writes a Gateway API `HTTPRoute` when your cluster supports it, and an Ingress otherwise.

### Check a chart before a release

```text
/docker-kubernetes:helm-review ./charts/catalog
```

The review is read-only. It points out concerns such as `latest` tags, missing probes, broad RBAC, absent NetworkPolicies, or template patterns that make a chart hard to operate.

## Commands

Use commands from inside Claude Code with the `docker-kubernetes:` prefix. In other agents, use the skill name without the prefix. `doctor`, `runtime-check`, `smoke-test`, `events`, and `cluster-audit` are Claude Code commands, not skills.

| Command | Use it when… |
|---|---|
| `/docker-kubernetes:doctor` | You want a quick local Docker and Kubernetes health check. |
| `/docker-kubernetes:runtime-check` | You need to know which host, WSL, Docker Desktop, Kubernetes, Helm, or local-cluster path is available. |
| `/docker-kubernetes:smoke-test` | You explicitly want to verify Docker, Compose, Helm, and kubectl locally. |
| `/docker-kubernetes:events [namespace] [Warning\|Normal]` | You need a recent, ordered event snapshot. |
| `/docker-kubernetes:cluster-audit [namespace]` | You want one opt-in, read-only Docker/Kubernetes/RBAC/Helm review. |
| `/docker-kubernetes:dockerfile [framework]` | You want a production-minded Dockerfile and `.dockerignore`. |
| `/docker-kubernetes:compose-file [services]` | You want a local multi-service Compose setup. |
| `/docker-kubernetes:docker-image-review <image> [report.json]` | An image is too big, or you want to know which problems to fix before shipping it. |
| `/docker-kubernetes:docker-debug [container-or-error]` | A build, image, or container is failing. |
| `/docker-kubernetes:k8s-debug <pod> [namespace]` | A pod or workload is not healthy. |
| `/docker-kubernetes:k8s-manifest <description>` | You want Kubernetes YAML from a plain-English description. |
| `/docker-kubernetes:helm-review [chart-path]` | You want a static Helm chart review. |
| `/docker-kubernetes:k8s-rbac-review [namespace]` | You want a least-privilege RBAC audit. |

The old names `compose`, `manifest`, and `rbac-review` still work in Claude Code.

## Built to be safe around real infrastructure

- Diagnostic commands use read-only Docker and Kubernetes operations by default.
- Changes such as `kubectl apply`, `delete`, `patch`, `edit`, image removal, or pruning require your explicit approval.
- The plugin does not print values from `.env` files or Kubernetes Secrets.
- In Claude Code, session hooks only look for project markers such as Dockerfiles, Compose files, charts, and manifest folders. They do not send project data to a separate service.
- The optional smoke test creates a temporary scratch image and temporary files, then removes them. It does not apply Kubernetes resources or install a Helm release.

Know which protection comes from where:

| Protection | Claude Code plugin | Other agents |
| --- | --- | --- |
| Skills tell the agent to read first and ask before changes | Yes | Yes |
| Reminders after commands such as `kubectl apply` | Yes, from a hook | No |
| A lock that stops a change | No | No |

Instructions guide an agent but cannot stop it. Keep your agent's own approval prompts on, and use a cluster login with only the access you need.

## Optional local tools

The plugin itself has no package installation step. These tools unlock the matching capabilities:

| Capability | What you need |
|---|---|
| Docker and Compose workflows | Docker Desktop or Docker Engine with `docker compose` |
| Kubernetes workflows | `kubectl` and a valid context, such as Docker Desktop’s `docker-desktop` |
| Vulnerability review | Trivy, Grype, or Docker Scout, or a report one of them wrote |
| Helm rendering smoke checks | Helm on your PATH (`brew install helm` on macOS; `winget install Helm.Helm` on Windows) |
| Image review and hooks | Node.js 18 or later on your PATH |

To run the deliberate local verification path:

```text
/docker-kubernetes:smoke-test --target host
```

## What the smoke test proves

When the tools are available, it checks all of the following without leaving a workload behind:

1. Docker daemon access.
2. A no-network `FROM scratch` image build, inspection, and cleanup.
3. Compose configuration rendering.
4. Helm linting and template rendering for a generated temporary chart.
5. kubectl client access and local object generation with an isolated kubeconfig.
6. Kubernetes API reachability.

## Current boundaries

- Helm review is intentionally static; it never runs `helm install` or `helm upgrade`.
- The plugin has no vulnerability scanner of its own. `docker-image-review` explains results from Trivy, Grype, or Docker Scout.
- The plugin does not yet include Kustomize workflows or Helm chart generation.
- Windows container scenarios are not specifically tuned.

## Developing the plugin

```bash
node tests/run.js
node tests/skills.js
claude plugin validate .
node bin/runtime-check.js
node bin/smoke-test.js --target host
```

The offline test suite does not need Docker, Kubernetes, Helm, or a live cluster. The runtime and smoke commands are explicit opt-in checks.

## Privacy and support

See [PRIVACY.md](PRIVACY.md) for the data-handling summary. For questions, feature requests, or bug reports, use the repository’s GitHub Issues page.

## License

MIT. See [LICENSE](LICENSE).
