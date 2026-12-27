---
name: docker-image-review
description: Review a built Docker image for size and known vulnerabilities, and explain each fix in plain words. Use when the user asks why an image is so big, how to make it smaller, whether an image is safe to ship, or what a Trivy, Grype, or Docker Scout report means.
license: MIT
compatibility: Needs Node.js 18 or later and the Docker CLI. Trivy, Grype, or Docker Scout is optional.
allowed-tools: Bash(docker image ls *) Read Grep Glob
---

# Review a Docker image

Find what makes an image big or risky, then explain each fix so that someone new to Docker can follow it. This skill only reads.

## Inputs

The user names an image that is already on this machine, such as `api:1.4.2`, and may give the path to a scanner report. If they name no image, run `docker image ls` and ask which one to review.

## Steps

1. Run the bundled check from this skill's folder, the folder that holds this file. Give any file as a full path. The check reads the image's settings and layer history. It never prints secret values, and it never pulls, builds, or changes an image.

```bash
node scripts/image-review.cjs "<image>"
```

2. If the image is not on this machine, stop and ask the user to build or pull it. Do not pull it yourself.

3. If the user has a Trivy or Grype JSON report, add `--scan "<report.json>"`.

4. If there is no report, check which scanner is installed with `trivy --version`, `grype version`, or `docker scout version`. Offer one scan and say what it sends or downloads. Run it only after the user agrees, and write the report outside the project folder.

| Scanner | Command | What it does online |
|---|---|---|
| Trivy | `trivy image --image-src docker --scanners vuln --format json --output "<report.json>" "<image>"` | Downloads its vulnerability database |
| Grype | `grype "docker:<image>" -o json --file "<report.json>"` | Downloads its vulnerability database |
| Docker Scout | `docker scout cves --only-severity critical,high "local://<image>"` | Sends the package list and layer digests to Docker |

   The bundled check reads Trivy and Grype reports. For Docker Scout, read its text output yourself. If no scanner is installed, finish the size review and say that vulnerabilities were not checked. Do not install a scanner.

5. If the project has a `Dockerfile`, read it. Match each finding to the line that causes it. A finding that matches no line comes from the base image, so the fix is a different or newer base image.

## How to explain the result

1. Start with one sentence: how big the image is, and whether anything needs fixing before it ships.
2. List at most five fixes, most useful first. Put exposed secrets first, then critical and high vulnerabilities that have a fixed version, then the biggest size savings.
3. For each fix, say what is wrong, why it matters, and what to change. Show the Dockerfile lines before and after when there is a Dockerfile.
4. Explain a term the first time you use it. For example, a layer is the set of files one Dockerfile step added.
5. Group vulnerabilities by the action that fixes them. One base image update often fixes many at once.
6. End with the commands to rebuild and check again.

## Example

> `api:1.4.2` is 1.31 GB, and one problem should be fixed before you ship it.
>
> 1. **A password is stored in the image.** `DB_PASSWORD` is set in the Dockerfile, so anyone who can download the image can read it. Change that password, remove the line, and pass the value when the container starts.
> 2. **Six known problems come from the old base image.** Rebuild with `docker build --pull -t api:1.4.3 .` to get the fixed system packages.
> 3. **Test tools are included, about 240 MB.** Use `npm ci --omit=dev` in the final stage.

## Be honest about the limits

- A clean scan means the scanner found nothing it knows about today. It does not prove the image is safe.
- Do not promise an exact saving. Say "up to" with the layer size, then measure after the rebuild.
- A vulnerable package is not always reachable by an attacker. Say so when it matters, but do not dismiss a finding without evidence.
- A version listed as fixed may be a major upgrade. Tell the user to run their tests.

## Do not

- Do not run `docker pull`, `docker build`, `docker push`, `docker image rm`, or `docker system prune` without asking the user first.
- Do not print secret values from `docker image inspect`, `docker history`, or the Dockerfile. Name the variable only.
- Do not edit the Dockerfile until the user agrees to the changes.
