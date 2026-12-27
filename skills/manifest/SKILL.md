---
name: manifest
description: Generate Kubernetes manifests from a plain-English description of what to deploy. Use when the user asks to write a Deployment, Service, Gateway, HTTPRoute, Ingress, ConfigMap, Secret, HorizontalPodAutoscaler, StatefulSet, or Job, or asks to turn a docker-compose file into Kubernetes manifests.
argument-hint: "<description of the workload>"
allowed-tools: Read Write Edit Glob
---

# Generate Kubernetes manifests

Write clean, idiomatic Kubernetes YAML for the workload described.

## Inputs

`$ARGUMENTS` is a description of what to deploy. Examples:

- `a Node app called api that talks to Postgres, 3 replicas, reachable at api.example.com`
- `a Redis statefulset with 10Gi persistent storage`
- `turn our docker-compose.yml into manifests for staging`

If `$ARGUMENTS` is vague, ask a small number of focused questions before generating anything:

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

## Example: simple web API

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  labels:
    app.kubernetes.io/name: api
    app.kubernetes.io/instance: api
spec:
  replicas: 3
  selector:
    matchLabels:
      app.kubernetes.io/name: api
      app.kubernetes.io/instance: api
  template:
    metadata:
      labels:
        app.kubernetes.io/name: api
        app.kubernetes.io/instance: api
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        fsGroup: 1000
      containers:
        - name: api
          image: ghcr.io/example/api:1.4.2
          ports:
            - containerPort: 3000
              name: http
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 512Mi
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 5
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 15
            periodSeconds: 10
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
---
apiVersion: v1
kind: Service
metadata:
  name: api
  labels:
    app.kubernetes.io/name: api
    app.kubernetes.io/instance: api
spec:
  selector:
    app.kubernetes.io/name: api
    app.kubernetes.io/instance: api
  ports:
    - name: http
      port: 80
      targetPort: http
  type: ClusterIP
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: api
spec:
  minAvailable: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: api
      app.kubernetes.io/instance: api
```

## Example: Gateway API with TLS

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: public
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  gatewayClassName: example-gateway-class  # from: kubectl get gatewayclass
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: api.example.com
      tls:
        mode: Terminate
        certificateRefs:
          - name: api-tls
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: api
spec:
  parentRefs:
    - name: public
      sectionName: https
  hostnames:
    - api.example.com
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: api
          port: 80
```

The annotation only works when cert-manager runs with its Gateway API support turned on. Without cert-manager, create the `api-tls` Secret another way. `backendRefs` needs the Service port number, not its name.

## Example: Ingress with TLS

Use this when the cluster has an Ingress controller and no Gateway API.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: api
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  ingressClassName: example-ingress-class  # from: kubectl get ingressclass
  tls:
    - hosts:
        - api.example.com
      secretName: api-tls
  rules:
    - host: api.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: api
                port:
                  name: http
```

## Example: HorizontalPodAutoscaler

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  minReplicas: 3
  maxReplicas: 20
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
```

## Example: StatefulSet with persistent storage

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: redis
  labels:
    app.kubernetes.io/name: redis
    app.kubernetes.io/instance: redis
spec:
  serviceName: redis
  replicas: 3
  selector:
    matchLabels:
      app.kubernetes.io/name: redis
      app.kubernetes.io/instance: redis
  template:
    metadata:
      labels:
        app.kubernetes.io/name: redis
        app.kubernetes.io/instance: redis
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 999
        fsGroup: 999
      containers:
        - name: redis
          image: redis:8.12-alpine
          ports:
            - containerPort: 6379
              name: redis
          resources:
            requests:
              cpu: 100m
              memory: 256Mi
            limits:
              cpu: 500m
              memory: 512Mi
          volumeMounts:
            - name: data
              mountPath: /data
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: standard
        resources:
          requests:
            storage: 10Gi
```

Pair a StatefulSet with a headless Service (`clusterIP: None`) so pods can be addressed individually by DNS.

## Example: ConfigMap and Secret

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: api-config
data:
  LOG_LEVEL: info
  FEATURE_FLAGS: "new-ui,beta-search"
---
apiVersion: v1
kind: Secret
metadata:
  name: api-secrets
type: Opaque
stringData:
  DATABASE_URL: postgres://app:CHANGEME@db.default.svc.cluster.local:5432/app
  JWT_SECRET: CHANGEME
```

Reference them from the Deployment:

```yaml
containers:
  - name: api
    envFrom:
      - configMapRef:
          name: api-config
      - secretRef:
          name: api-secrets
```

Never commit real Secret values to git. Use Sealed Secrets, SOPS, or an external secrets operator for production.

## Example: CronJob

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-cleanup
spec:
  schedule: "0 2 * * *"
  concurrencyPolicy: Forbid
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 1
  jobTemplate:
    spec:
      backoffLimit: 2
      template:
        spec:
          restartPolicy: OnFailure
          securityContext:
            runAsNonRoot: true
            runAsUser: 1000
          containers:
            - name: cleanup
              image: ghcr.io/example/cleanup:1.0.0
              resources:
                requests:
                  cpu: 50m
                  memory: 64Mi
                limits:
                  cpu: 200m
                  memory: 128Mi
```

## Do not

- Do not set resource limits lower than requests.
- Do not use `image: <name>` without a tag or digest.
- Do not default to `runAsUser: 0` or leave `runAsNonRoot` unset.
- Do not use deprecated API versions such as `extensions/v1beta1`, `apps/v1beta1`, `networking.k8s.io/v1beta1`, `policy/v1beta1`, or `autoscaling/v2beta2`.
- Do not write `Endpoints` objects. That API is deprecated since Kubernetes 1.33. Use `EndpointSlice` for a Service without a selector.
