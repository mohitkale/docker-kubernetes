---
name: k8s-manifest
description: Generate Kubernetes manifests from a plain-English description of what to deploy. Use when the user asks to write a Deployment, Service, Gateway, HTTPRoute, Ingress, ConfigMap, Secret, HorizontalPodAutoscaler, StatefulSet, or Job, or asks to turn a docker-compose file into Kubernetes manifests.
license: MIT
allowed-tools: Read Write Edit Glob
---

# Generate Kubernetes manifests

Write clean, idiomatic Kubernetes YAML for the workload described.

## Inputs

The user describes what to deploy. Examples:

- `a Node app called api that talks to Postgres, 3 replicas, reachable at api.example.com`
- `a Redis statefulset with 10Gi persistent storage`
- `turn our docker-compose.yml into manifests for staging`

If the description is vague, ask a small number of focused questions before generating anything:

- Image name and tag.
- Replica count.
- Ports the app listens on.
- Whether it needs persistent storage.
- Whether it needs to be reachable from outside the cluster and, if so, whether the cluster has a Gateway API or Ingress controller and which class it uses.

## Required characteristics

Every manifest you produce must follow these rules:

1. **Labels and selectors**: use `app.kubernetes.io/name` and `app.kubernetes.io/instance` consistently across Deployment, Service, and related resources.
2. **Resource requests and limits**: every container must have `resources.requests` and `resources.limits`. Use reasonable defaults if the user did not specify.
3. **Probes**: include `readinessProbe` and `livenessProbe` when the app exposes an HTTP endpoint. Use `startupProbe` for slow-starting apps.
4. **Security context**: run as a non-root user (`runAsNonRoot: true`, `runAsUser: <uid>`), drop all capabilities, and set `readOnlyRootFilesystem: true` where the app allows it.
5. **Image tag**: never `latest`. Always a specific version or digest.
6. **PodDisruptionBudget**: include one for workloads with more than one replica.
7. **ConfigMap vs Secret**: non-sensitive config goes in a ConfigMap, secrets go in a Secret. Never put secrets in ConfigMaps.
8. **Namespace**: if the user specified one, use it. Otherwise omit the namespace field so manifests stay namespace-agnostic.
9. **API versions**: use the latest stable API versions: `apps/v1`, `networking.k8s.io/v1`, `autoscaling/v2`, `policy/v1`, `gateway.networking.k8s.io/v1`.
10. **External traffic**: choose between Gateway API and Ingress with the rules below.

## Gateway API or Ingress

Kubernetes recommends Gateway API over Ingress. The Ingress API is still supported and has no removal date, but it is frozen and gets no new features.

- **Cluster has a Gateway API controller**: write an `HTTPRoute`. Attach it to the platform team's existing `Gateway` if there is one, and create a `Gateway` only when the user owns that layer.
- **Cluster only has an Ingress controller, or the repo already uses Ingress**: write an `Ingress` and match the existing `ingressClassName`.
- **Not known**: ask. Gateway API is a set of CRDs plus a controller, so the manifests do nothing on a cluster without them. The user can check with `kubectl get gatewayclass` and `kubectl get ingressclass`.
- **New install of the community ingress-nginx controller**: do not recommend it. The project was retired in March 2026 and gets no security fixes. Existing installs keep running, so suggest planning a move. This is a different project from the NGINX Ingress Controller that F5 maintains.

## Output steps

1. Decide how to split the manifests. Default: one file per kind, grouped in a `k8s/` or `manifests/` directory. If there is an existing layout, follow it.
2. Write each manifest as a separate YAML file, or a single file with `---` separators if the user prefers.
3. Show the commands to apply and verify:

```bash
kubectl apply -f k8s/
kubectl rollout status deployment/<name>
kubectl get pods -l app.kubernetes.io/name=<name>,app.kubernetes.io/instance=<instance>
```

## Examples

Read only the file you need, and follow its labels, security settings, and probes.

| File | Read it for |
| --- | --- |
| [references/web-api.md](references/web-api.md) | A Deployment, Service, and PodDisruptionBudget |
| [references/external-traffic.md](references/external-traffic.md) | A Gateway API route or an Ingress, both with TLS |
| [references/other-workloads.md](references/other-workloads.md) | A HorizontalPodAutoscaler, StatefulSet, ConfigMap, Secret, or CronJob |

## Do not

- Do not set resource limits lower than requests.
- Do not use `image: <name>` without a tag or digest.
- Do not default to `runAsUser: 0` or leave `runAsNonRoot` unset.
- Do not use deprecated API versions such as `extensions/v1beta1`, `apps/v1beta1`, `networking.k8s.io/v1beta1`, `policy/v1beta1`, or `autoscaling/v2beta2`.
- Do not write `Endpoints` objects. That API is deprecated since Kubernetes 1.33. Use `EndpointSlice` for a Service without a selector.
