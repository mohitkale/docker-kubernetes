#!/usr/bin/env node
// Read-only review of a local Docker image: what takes up space, what is risky,
// and which packages in a scanner report can be fixed.
const { spawnSync } = require("child_process");
const fs = require("fs");

const TIMEOUT_MS = 30000;
const MB = 1000 * 1000;
const BIG_COPY = 100 * MB;
const OLD_IMAGE_DAYS = 90;
const MAX_PACKAGES = 15;
const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];
const OS_PACKAGE_TYPES = new Set(["apk", "deb", "rpm", "alpm", "portage"]);
const SECRET_NAME = /(passw(or)?d|secret|token|api_?key|access_?key|private_?key|credential)/i;

function parseArgs(argv) {
  const options = { image: "", scan: "", fixture: "", platform: "" };
  for (let index = 2; index < argv.length; index++) {
    const arg = argv[index];
    if (["--scan", "--fixture", "--platform"].includes(arg)) {
      if (!argv[index + 1]) throw new Error(`${arg} needs a value`);
      options[arg.slice(2)] = argv[++index];
    } else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("-")) throw new Error(`unknown option: ${arg}`);
    else if (options.image) throw new Error("pass one image at a time");
    else options.image = arg;
  }
  return options;
}

function printHelp() {
  console.log("Usage: node scripts/image-review.cjs <image> [--scan report.json] [--platform os/arch]");
  console.log("");
  console.log("Reviews an image that is already on this machine. It does not pull, build, scan, or change anything.");
  console.log("--scan reads a JSON report that Trivy or Grype has already written.");
}

function docker(args, label, fixture) {
  if (fixture) {
    const hit = fixture.commands[label];
    if (!hit) return { status: 1, stdout: "", stderr: `fixture command not found: ${label}` };
    const stdout = typeof hit.stdout === "string" ? hit.stdout
      : label === "history" ? (hit.stdout || []).map(entry => JSON.stringify(entry)).join("\n")
        : JSON.stringify(hit.stdout || "");
    return { status: hit.status || 0, stdout, stderr: hit.stderr || "" };
  }
  const result = spawnSync("docker", args, { encoding: "utf8", timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 32 * MB });
  if (result.error && result.error.code === "ENOENT") return { status: 127, stdout: "", stderr: "docker is not installed or not on PATH" };
  return {
    status: typeof result.status === "number" ? result.status : 1,
    stdout: result.stdout || "",
    stderr: result.stderr || (result.error ? result.error.message : "")
  };
}

function parseSize(value) {
  const match = String(value).trim().match(/^([\d.]+)\s*([kMGT]?)B?$/i);
  if (!match) return 0;
  const power = { "": 0, K: 1, M: 2, G: 3, T: 4 }[match[2].toUpperCase()];
  return Math.round(Number(match[1]) * 1000 ** power);
}

function formatSize(bytes) {
  if (bytes >= 1000 * MB) return `${(bytes / (1000 * MB)).toFixed(2)} GB`;
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.round(bytes / 1000)} kB`;
}

// Split a history entry into its instruction and command, without build argument values.
function parseStep(createdBy) {
  let text = String(createdBy || "").replace(/\s+/g, " ").replace(/ ?# buildkit$/, "").trim();
  text = text.replace(/^\/bin\/sh -c #\(nop\) ?/, "").trim();
  if (/^\/bin\/sh -c /.test(text)) text = `RUN ${text}`;
  text = text.replace(/^RUN \|\d+ .*?(?=\/bin\/(?:ba|a)?sh )/, "RUN ");
  text = text.replace(/^RUN \/bin\/(?:ba|a)?sh (?:-o pipefail )?-\w*c /, "RUN ");
  const instruction = (text.match(/^([A-Z]+)\b/) || ["", "OTHER"])[1];
  return { instruction, text };
}

// Only the program names and subcommands are shown, so values typed into a command stay out of the report.
function describeStep(step) {
  if (step.instruction !== "RUN") {
    if (step.instruction === "COPY" || step.instruction === "ADD") return `${step.instruction} step`;
    return step.instruction === "OTHER" ? "base image content" : `${step.instruction} step`;
  }
  const known = [
    [/\bapt(-get)? install\b/, "apt-get install"], [/\bapk\b.*\badd\b/, "apk add"], [/\b(dnf|yum|microdnf)\b.*\binstall\b/, "dnf or yum install"],
    [/\bnpm (ci|install|i)\b/, "npm install"], [/\b(yarn|pnpm)\b/, "yarn or pnpm"], [/\bpip3? install\b/, "pip install"],
    [/\bch(own|mod) -R\b/, "recursive chown or chmod"], [/\b(go build|cargo build|mvn|gradle)\b/, "application build"]
  ].filter(([pattern]) => pattern.test(step.text)).map(([, label]) => label);
  return known.length > 0 ? `RUN step: ${known.join(", ")}` : "RUN step";
}

function secretNames(config, steps) {
  const names = new Set();
  for (const entry of config.Env || []) {
    const [name, ...rest] = entry.split("=");
    if (SECRET_NAME.test(name) && rest.join("=") !== "" && !/_FILE$/i.test(name)) names.add(`${name} (environment variable)`);
  }
  for (const step of steps) {
    if (step.raw.instruction !== "ARG" && !/^RUN \|\d+ /.test(step.createdBy)) continue;
    for (const match of step.createdBy.matchAll(/(?:^|\s)([A-Za-z_][A-Za-z0-9_]*)=(\S+)/g)) {
      if (SECRET_NAME.test(match[1])) names.add(`${match[1]} (build argument)`);
    }
  }
  return [...names];
}

function reviewImage(inspect, steps, now) {
  const config = inspect.Config || {};
  const findings = [];
  const add = (level, title, why, fix) => findings.push({ level, title, why, fix });
  const runs = steps.filter(step => step.raw.instruction === "RUN");
  const matching = pattern => runs.filter(step => step.size > 0 && pattern.test(step.raw.text));

  const secrets = secretNames(config, steps);
  if (secrets.length > 0) {
    add("high", `Possible secrets stored in the image: ${secrets.join(", ")}`,
      "Anyone who can pull the image can read these values, even if a later step removes them.",
      "Replace the exposed value, then pass it at run time, or use a build secret with RUN --mount=type=secret.");
  }

  const user = String(config.User || "").split(":")[0];
  if (["", "0", "root"].includes(user)) {
    add("medium", "The container runs as root",
      "If someone breaks into the app, they start with full rights inside the container.",
      "Add a USER line with a non-root user near the end of the Dockerfile.");
  }

  const aptLists = matching(/\bapt(-get)? install\b/).filter(step =>
    !/rm -rf? [^&;|]*\/var\/lib\/apt/.test(step.raw.text));
  if (aptLists.length > 0) {
    add("low", "Package lists were left behind after apt-get install",
      "The lists are only needed during the install, so they are dead weight in the image.",
      "Add rm -rf /var/lib/apt/lists/* to the end of the same RUN line. A separate RUN line does not make the image smaller.");
  }
  if (matching(/\bapk\b(?!.*--no-cache).*\badd\b/).some(step => !/\/var\/cache\/apk/.test(step.raw.text))) {
    add("low", "apk add was run without --no-cache", "The package index stays in the image after the install.", "Use apk add --no-cache.");
  }
  if (matching(/\bpip3? install\b/).some(step => !/--no-cache-dir/.test(step.raw.text))
      && !(config.Env || []).some(entry => /^PIP_NO_CACHE_DIR=(1|true|on|yes)$/i.test(entry))) {
    add("low", "pip install may have kept its download cache", "Cached downloads are not used when the app runs.",
      "Use pip install --no-cache-dir, or a cache mount with RUN --mount=type=cache.");
  }
  if (matching(/\bnpm (ci|install|i)\b/).some(step =>
    !/--omit[= ]dev|--production|--only[= ]prod|npm prune/.test(step.raw.text) && !/ (-g|--global)\b/.test(step.raw.text))
      && !(config.Env || []).includes("NODE_ENV=production")) {
    add("medium", "npm installed development packages into the final image",
      "Test and build tools make the image bigger and add packages that can have vulnerabilities.",
      "Use npm ci --omit=dev in the final stage and do the build in an earlier stage.");
  }
  if (matching(/\b(build-essential|build-base|gcc|g\+\+|python3-dev|musl-dev)\b/).some(step =>
    !/\b(purge|autoremove|apk del)\b/.test(step.raw.text))) {
    add("medium", "Compilers or build tools are in the final image",
      "They are only needed while building. They take space and help an attacker who gets in.",
      "Move the build into its own stage and copy only the result into the final stage. If the tools come from the base image, use its slim variant.");
  }
  if (matching(/\bch(own|mod) -R\b/).some(step => step.size >= 10 * MB)) {
    add("medium", "A recursive chown or chmod stored a second copy of the files",
      "Changing the owner in a later layer saves every changed file again.",
      "Set the owner while copying: COPY --chown=user:group.");
  }
  if (steps.some(step => ["COPY", "ADD"].includes(step.raw.instruction) && /^(COPY|ADD) (--\S+ )*\. /.test(step.raw.text) && step.size >= BIG_COPY)) {
    add("medium", "A COPY of the whole project folder is over 100 MB",
      "It may include .git, local dependencies, test data, or secrets.",
      "Add a .dockerignore file, or copy only the folders the app needs.");
  }

  const created = Date.parse(inspect.Created);
  const ageDays = Math.floor((now - created) / 86400000);
  if (created > Date.parse("2000-01-01") && ageDays > OLD_IMAGE_DAYS) {
    add("medium", `The image was built ${ageDays} days ago`,
      "Fixes released for the base image since then are not included.",
      "Rebuild with docker build --pull so Docker fetches the newest version of the base tag.");
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return findings.sort((a, b) => rank[a.level] - rank[b.level]);
}

function normalizeSeverity(value) {
  const upper = String(value || "").toUpperCase();
  if (upper === "NEGLIGIBLE") return "LOW";
  return SEVERITIES.includes(upper) ? upper : "UNKNOWN";
}

function readScan(report) {
  if (Array.isArray(report.matches)) {
    return {
      tool: "Grype",
      target: report.source && report.source.target && report.source.target.userInput || "",
      items: report.matches.map(({ vulnerability = {}, artifact = {} }) => ({
        id: vulnerability.id,
        severity: normalizeSeverity(vulnerability.severity),
        name: artifact.name,
        installed: artifact.version,
        fixed: ((vulnerability.fix || {}).versions || []).join(", "),
        isOs: OS_PACKAGE_TYPES.has(artifact.type),
        path: ((artifact.locations || [])[0] || {}).path || ""
      }))
    };
  }
  if (report.SchemaVersion && (report.ArtifactName !== undefined || Array.isArray(report.Results))) {
    return {
      tool: "Trivy",
      target: report.ArtifactName || "",
      items: (report.Results || []).flatMap(result => (result.Vulnerabilities || []).map(item => ({
        id: item.VulnerabilityID,
        severity: normalizeSeverity(item.Severity),
        name: item.PkgName,
        installed: item.InstalledVersion,
        fixed: item.FixedVersion || "",
        isOs: result.Class === "os-pkgs",
        path: item.PkgPath || (result.Class === "os-pkgs" ? "" : result.Target || "")
      })))
    };
  }
  throw new Error("this is not a Trivy or Grype JSON report");
}

function groupPackages(items) {
  const groups = new Map();
  for (const item of items) {
    const key = [item.name, item.installed, item.isOs, item.path].join("|");
    const group = groups.get(key) || { ...item, ids: new Set(), fixes: new Set(), unfixed: 0 };
    if (SEVERITIES.indexOf(item.severity) < SEVERITIES.indexOf(group.severity)) group.severity = item.severity;
    group.ids.add(item.id);
    if (item.fixed) group.fixes.add(item.fixed);
    else group.unfixed++;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) =>
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)
    || Number(b.fixes.size > 0) - Number(a.fixes.size > 0)
    || b.ids.size - a.ids.size
    || String(a.name).localeCompare(String(b.name)));
}

function packageFix(group) {
  if (group.fixes.size === 0) return "No fixed version is listed yet. Check whether the app needs this package, or whether a smaller base image leaves it out.";
  if (group.isOs) return "Comes from the operating system packages. Rebuild with docker build --pull. If it is still there, move to a newer base image tag.";
  if (/(^|\/)usr\/(local\/)?lib\/node_modules\/(npm|corepack)\//.test(group.path)) {
    return "Bundled with npm in the base image, not one of the app's own packages. Use a newer Node.js base image.";
  }
  return "One of the app's packages. Update it in the project's dependency and lock files, then rebuild.";
}

function printSize(steps) {
  const total = steps.reduce((sum, step) => sum + step.size, 0);
  console.log(`Size: ${formatSize(total)} across ${steps.filter(step => step.size > 0).length} layers, base image included`);
  const biggest = steps.filter(step => step.size > 0).sort((a, b) => b.size - a.size).slice(0, 5);
  if (biggest.length > 0) console.log("Biggest layers:");
  for (const step of biggest) {
    const share = Math.round((step.size / total) * 100);
    console.log(`- ${formatSize(step.size)} (${share}%) ${describeStep(step.raw)}, history line ${step.line}`);
  }
}

function printFindings(findings) {
  console.log("\nFindings:");
  if (findings.length === 0) console.log("- None from the layer and configuration checks.");
  findings.forEach((finding, index) => {
    console.log(`${index + 1}. [${finding.level}] ${finding.title}`);
    console.log(`   Why it matters: ${finding.why}`);
    console.log(`   Fix: ${finding.fix}`);
  });
}

function printScan(scan, image) {
  const unique = new Map();
  for (const item of scan.items) {
    const current = unique.get(item.id);
    if (!current || SEVERITIES.indexOf(item.severity) < SEVERITIES.indexOf(current)) unique.set(item.id, item.severity);
  }
  const counts = SEVERITIES.map(severity => `${[...unique.values()].filter(value => value === severity).length} ${severity.toLowerCase()}`);
  console.log(`\nVulnerabilities (${scan.tool} report for ${scan.target || "an unnamed target"}): ${unique.size} total, ${counts.join(", ")}`);
  if (scan.target && !scan.target.includes(image)) console.log(`Note: the report names ${scan.target}, not ${image}. Check that it covers this image.`);
  const groups = groupPackages(scan.items);
  groups.slice(0, MAX_PACKAGES).forEach((group, index) => {
    const ids = [...group.ids];
    const fixes = [...group.fixes];
    console.log(`${index + 1}. [${group.severity.toLowerCase()}] ${group.name} ${group.installed}: ${ids.length} known problem${ids.length === 1 ? "" : "s"} (${ids.slice(0, 3).join(", ")}${ids.length > 3 ? ", ..." : ""})`);
    if (fixes.length > 0) console.log(`   Fixed in: ${fixes.join("; ")}${group.unfixed > 0 ? ` (${group.unfixed} without a fix yet)` : ""}`);
    console.log(`   Fix: ${packageFix(group)}`);
  });
  if (groups.length > MAX_PACKAGES) console.log(`...and ${groups.length - MAX_PACKAGES} more packages in the report.`);
  if (unique.size === 0) console.log("- The report lists none. That covers only what the scanner knew when it ran.");
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function main() {
  const options = parseArgs(process.argv);
  if (options.help || !options.image) {
    printHelp();
    if (!options.help) process.exitCode = 1;
    return;
  }
  const fixture = options.fixture ? JSON.parse(fs.readFileSync(options.fixture, "utf8")) : null;
  const platform = options.platform ? ["--platform", options.platform] : [];

  const inspected = docker(["image", "inspect", ...platform, options.image], "inspect", fixture);
  if (inspected.status !== 0) {
    if (/no such image|not found/i.test(inspected.stderr)) {
      return fail(`${options.image} is not on this machine. Build it or pull it first. This check never pulls images.`);
    }
    return fail(`Could not read the image: ${inspected.stderr.trim().split("\n")[0]}`);
  }
  const inspect = JSON.parse(inspected.stdout)[0];
  const history = docker(["image", "history", "--no-trunc", "--human=false", "--format", "json", ...platform, options.image], "history", fixture);
  if (history.status !== 0) return fail(`Could not read the image history: ${history.stderr.trim().split("\n")[0]}`);

  const steps = history.stdout.split("\n").filter(Boolean).map((line, index) => {
    const entry = JSON.parse(line);
    return { line: index + 1, size: parseSize(entry.Size), createdBy: entry.CreatedBy || "", raw: parseStep(entry.CreatedBy) };
  });
  const scan = options.scan ? readScan(JSON.parse(fs.readFileSync(options.scan, "utf8"))) : null;
  const now = fixture && fixture.now ? Date.parse(fixture.now) : Date.now();

  console.log(`Image review: ${options.image}`);
  console.log(`Platform: ${inspect.Os}/${inspect.Architecture}`);
  printSize(steps);
  printFindings(reviewImage(inspect, steps, now));
  if (scan) printScan(scan, options.image);
  else console.log("\nVulnerabilities: not checked. Pass a Trivy or Grype JSON report with --scan.");
}

try {
  main();
} catch (error) {
  fail(`Image review failed: ${error.message}`);
}
