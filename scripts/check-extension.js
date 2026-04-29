const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const projectRoot = path.resolve(__dirname, "..");
const extensionRoot = path.join(projectRoot, "extension");
const manifestPath = path.join(extensionRoot, "manifest.json");

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function ensureFileExists(filePath, label) {
  if (!fs.existsSync(filePath)) {
    fail(`${label} is missing: ${path.relative(projectRoot, filePath)}`);
  }
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    fail(`Failed to parse JSON at ${path.relative(projectRoot, filePath)}: ${error.message}`);
  }
}

function checkJavaScriptSyntax(filePath) {
  const result = spawnSync(process.execPath, ["--check", filePath], {
    cwd: projectRoot,
    encoding: "utf8"
  });

  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    fail(`JavaScript syntax check failed for ${path.relative(projectRoot, filePath)}\n${output}`);
  }
}

function validateManifest(manifest) {
  if (manifest.manifest_version !== 3) {
    fail("manifest_version must be 3.");
  }

  if (!manifest.name || !manifest.version) {
    fail("manifest.json must include name and version.");
  }

  if (!manifest.background?.service_worker) {
    fail("manifest.json must define background.service_worker.");
  }

  if (!manifest.action?.default_popup) {
    fail("manifest.json must define action.default_popup.");
  }

  if (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length === 0) {
    fail("manifest.json must include at least one content script entry.");
  }
}

function validateManifestFiles(manifest) {
  ensureFileExists(path.join(extensionRoot, manifest.background.service_worker), "Background service worker");
  ensureFileExists(path.join(extensionRoot, manifest.action.default_popup), "Popup HTML");

  for (const contentScript of manifest.content_scripts) {
    for (const scriptPath of contentScript.js || []) {
      ensureFileExists(path.join(extensionRoot, scriptPath), "Content script");
    }
  }
}

function collectJavaScriptFiles(manifest) {
  const files = new Set();

  files.add(path.join(extensionRoot, manifest.background.service_worker));

  for (const contentScript of manifest.content_scripts) {
    for (const scriptPath of contentScript.js || []) {
      files.add(path.join(extensionRoot, scriptPath));
    }
  }

  const popupScriptRegex = /<script[^>]+src="([^"]+)"/g;
  const popupHtmlPath = path.join(extensionRoot, manifest.action.default_popup);
  const popupHtml = fs.readFileSync(popupHtmlPath, "utf8");
  let match;

  while ((match = popupScriptRegex.exec(popupHtml)) !== null) {
    files.add(path.resolve(path.dirname(popupHtmlPath), match[1]));
  }

  return Array.from(files);
}

function main() {
  ensureFileExists(manifestPath, "Manifest");

  const manifest = readJson(manifestPath);
  validateManifest(manifest);
  validateManifestFiles(manifest);

  const jsFiles = collectJavaScriptFiles(manifest);

  jsFiles.forEach((filePath) => {
    ensureFileExists(filePath, "JavaScript file");
    checkJavaScriptSyntax(filePath);
  });

  console.log("Extension baseline check passed.");
}

main();
