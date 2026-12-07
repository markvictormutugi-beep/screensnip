const chooseFolderButton = document.querySelector("#choose-folder");
const scanButton = document.querySelector("#scan-folder");
const deleteButton = document.querySelector("#delete-files");
const installButton = document.querySelector("#install-button");
const retentionSelect = document.querySelector("#retention");
const statusMessage = document.querySelector("#status");
const resultsList = document.querySelector("#results");

let selectedDirectory;
let eligibleFiles = [];
let installPrompt;

function setStatus(message) {
  statusMessage.textContent = message;
}

function isScreenshotImage(name) {
  const lowerName = name.toLowerCase();
  const imageExtension = /\.(png|jpe?g|bmp|gif|tiff?|webp)$/i.test(name);
  const screenshotName =
    lowerName.includes("screenshot") ||
    lowerName.includes("screen shot") ||
    lowerName.includes("snip");
  return imageExtension && screenshotName;
}

async function requestReadWritePermission(directory) {
  const options = { mode: "readwrite" };
  if ((await directory.queryPermission(options)) === "granted") {
    return true;
  }
  return (await directory.requestPermission(options)) === "granted";
}

function clearResults() {
  eligibleFiles = [];
  resultsList.replaceChildren();
  deleteButton.disabled = true;
}

retentionSelect.addEventListener("change", () => {
  if (selectedDirectory) {
    clearResults();
    setStatus("Retention period changed. Scan the folder again to refresh the review list.");
  }
});

chooseFolderButton.addEventListener("click", async () => {
  if (!("showDirectoryPicker" in window)) {
    setStatus("This browser does not support folder access. Try a current desktop Chromium browser or use the native Android app.");
    return;
  }

  try {
    selectedDirectory = await window.showDirectoryPicker({ mode: "readwrite" });
    if (!(await requestReadWritePermission(selectedDirectory))) {
      selectedDirectory = undefined;
      setStatus("Folder access was not granted.");
      return;
    }

    clearResults();
    scanButton.disabled = false;
    setStatus(`Selected folder: ${selectedDirectory.name}`);
  } catch (error) {
    if (error.name !== "AbortError") {
      setStatus(`Could not open the folder: ${error.message}`);
    }
  }
});

scanButton.addEventListener("click", async () => {
  if (!selectedDirectory) {
    setStatus("Choose a folder first.");
    return;
  }

  clearResults();
  scanButton.disabled = true;
  setStatus("Scanning selected folder…");
  const cutoff = Date.now() - Number(retentionSelect.value) * 24 * 60 * 60 * 1000;

  try {
    for await (const entry of selectedDirectory.values()) {
      if (entry.kind !== "file" || !isScreenshotImage(entry.name)) {
        continue;
      }

      const file = await entry.getFile();
      if (file.lastModified < cutoff) {
        eligibleFiles.push({ entry, file });
      }
    }

    eligibleFiles.sort((a, b) => a.file.lastModified - b.file.lastModified);
    for (const { file } of eligibleFiles) {
      const item = document.createElement("li");
      item.textContent = `${file.name} — ${new Date(file.lastModified).toLocaleDateString()}`;
      resultsList.append(item);
    }

    deleteButton.disabled = eligibleFiles.length === 0;
    setStatus(
      eligibleFiles.length
        ? `${eligibleFiles.length} file(s) are older than ${retentionSelect.value} days. Review the list before removing them.`
        : `No matching screenshot files older than ${retentionSelect.value} days were found.`,
    );
  } catch (error) {
    clearResults();
    setStatus(`Could not scan this folder: ${error.message}`);
  } finally {
    scanButton.disabled = false;
  }
});

deleteButton.addEventListener("click", async () => {
  if (!eligibleFiles.length || !selectedDirectory) {
    return;
  }
  if (!(await requestReadWritePermission(selectedDirectory))) {
    setStatus("Folder write permission is required to remove files.");
    return;
  }
  if (!window.confirm(`Remove ${eligibleFiles.length} reviewed screenshot file(s)?`)) {
    return;
  }

  let removed = 0;
  const failures = [];
  for (const { entry } of eligibleFiles) {
    try {
      await entry.remove();
      removed += 1;
    } catch (error) {
      failures.push(`${entry.name}: ${error.message}`);
    }
  }

  clearResults();
  if (failures.length) {
    setStatus(`${removed} file(s) removed. ${failures.length} could not be removed: ${failures.join("; ")}`);
  } else {
    setStatus(`${removed} file(s) removed.`);
  }
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});

installButton.addEventListener("click", async () => {
  if (!installPrompt) {
    return;
  }
  await installPrompt.prompt();
  installPrompt = undefined;
  installButton.hidden = true;
});

if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
  navigator.serviceWorker.register("./service-worker.js").catch((error) => {
    setStatus(`Offline installation setup failed: ${error.message}`);
  });
}
