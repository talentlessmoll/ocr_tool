import { createWorker } from "https://esm.sh/tesseract.js@5.0.4";
import * as pdfjsLib from "https://esm.sh/pdfjs-dist@4.0.379/build/pdf.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://esm.sh/pdfjs-dist@4.0.379/build/pdf.worker.mjs";

const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("fileInput");
const browseBtn = document.getElementById("browseBtn");
const pasteBtn = document.getElementById("pasteBtn");
const langSelect = document.getElementById("langSelect");
const enhanceToggle = document.getElementById("enhanceToggle");
const forceOcrToggle = document.getElementById("forceOcrToggle");
const scaleSelect = document.getElementById("scaleSelect");

const progressPanel = document.getElementById("progressPanel");
const progTitle = document.getElementById("progTitle");
const progSub = document.getElementById("progSub");
const progBar = document.getElementById("progBar");
const progBarWrap = document.getElementById("progBarWrap");
const cancelBtn = document.getElementById("cancelBtn");

const batchBar = document.getElementById("batchBar");
const batchSummary = document.getElementById("batchSummary");
const addMoreBtn = document.getElementById("addMoreBtn");
const copyAllBtn = document.getElementById("copyAllBtn");
const downloadAllBtn = document.getElementById("downloadAllBtn");
const clearAllBtn = document.getElementById("clearAllBtn");

const resultsList = document.getElementById("resultsList");
const toastEl = document.getElementById("toast");
const themeToggle = document.getElementById("themeToggle");
const themeMeta = document.getElementById("themeMeta");

let results = []; // { id, name, text, source, confidence, error, thumbUrl }
let isCancelled = false;
let isBusy = false;
let toastTimer = null;

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"]);

// Theme toggle
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  if (themeMeta) themeMeta.setAttribute("content", theme === "dark" ? "#0f1412" : "#f7f7f4");
}
applyTheme(document.documentElement.getAttribute("data-theme") || "light");
themeToggle.addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    localStorage.setItem("hexaro_ocr_theme", next);
  } catch (e) {}
});

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2100);
}

async function copyText(text, label = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    showToast(label);
  }
}

function downloadFile(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function baseName(name) {
  return name.replace(/\.[^/.]+$/, "") || "extracted";
}

function getExt(name = "") {
  const parts = name.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() : "";
}

function detectKind(file) {
  const type = (file.type || "").toLowerCase();
  const ext = getExt(file.name);
  if (type === "application/pdf" || ext === "pdf") return "pdf";
  if (type.startsWith("image/") || IMAGE_EXTS.has(ext)) return "image";
  return "unknown";
}

function countWords(text) {
  const t = (text || "").trim();
  return t ? t.split(/\s+/).length : 0;
}

function setProgress(pct, title, sub) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  progBar.style.width = `${clamped}%`;
  progBarWrap.setAttribute("aria-valuenow", String(clamped));
  if (title !== undefined) progTitle.textContent = title;
  if (sub !== undefined) progSub.textContent = sub;
}

function updateBatchBar() {
  const okItems = results.filter((r) => !r.error);
  if (results.length === 0) {
    batchBar.hidden = true;
    return;
  }
  batchBar.hidden = false;
  const totalWords = okItems.reduce((sum, r) => sum + countWords(r.text), 0);
  const errCount = results.length - okItems.length;
  batchSummary.textContent =
    `${results.length} file${results.length === 1 ? "" : "s"} · ${totalWords.toLocaleString()} words` +
    (errCount ? ` · ${errCount} error${errCount === 1 ? "" : "s"}` : "");
}

function renderResultCard(entry) {
  const card = document.createElement("article");
  card.className = "res-card" + (entry.error ? " is-error" : "");

  const head = document.createElement("div");
  head.className = "res-head";

  const metaWrap = document.createElement("div");
  metaWrap.className = "res-meta-wrap";
  if (entry.thumbUrl) {
    const img = document.createElement("img");
    img.className = "res-thumb";
    img.src = entry.thumbUrl;
    img.alt = "";
    metaWrap.appendChild(img);
  }

  const info = document.createElement("div");
  const h3 = document.createElement("h3");
  h3.className = "res-name";
  h3.textContent = entry.name;
  info.appendChild(h3);

  const stats = document.createElement("p");
  stats.className = "res-stats mono";
  const wc = countWords(entry.text);
  stats.textContent = entry.error
    ? "Failed"
    : `${entry.source} · ${wc.toLocaleString()} words · ${entry.text.length.toLocaleString()} chars`;
  if (!entry.error && typeof entry.confidence === "number") {
    const cSpan = document.createElement("span");
    cSpan.className = entry.confidence >= 75 ? "conf-ok" : "conf-low";
    cSpan.textContent = ` · ${Math.round(entry.confidence)}% conf`;
    stats.appendChild(cSpan);
  }
  info.appendChild(stats);
  metaWrap.appendChild(info);
  head.appendChild(metaWrap);

  if (!entry.error) {
    const acts = document.createElement("div");
    acts.className = "res-acts";

    const cpBtn = document.createElement("button");
    cpBtn.className = "btn btn-secondary btn-sm";
    cpBtn.type = "button";
    cpBtn.textContent = "Copy";
    cpBtn.addEventListener("click", () => copyText(entry.text, `Copied ${entry.name}`));

    const txtBtn = document.createElement("button");
    txtBtn.className = "btn btn-secondary btn-sm";
    txtBtn.type = "button";
    txtBtn.textContent = ".txt";
    txtBtn.addEventListener("click", () => downloadFile(`${baseName(entry.name)}.txt`, entry.text));

    const mdBtn = document.createElement("button");
    mdBtn.className = "btn btn-secondary btn-sm";
    mdBtn.type = "button";
    mdBtn.textContent = ".md";
    mdBtn.addEventListener("click", () =>
      downloadFile(
        `${baseName(entry.name)}.md`,
        `# ${entry.name}\n\n${entry.text}\n`,
        "text/markdown;charset=utf-8"
      )
    );

    acts.append(cpBtn, txtBtn, mdBtn);
    head.appendChild(acts);
  }

  card.appendChild(head);

  if (entry.error) {
    const p = document.createElement("p");
    p.className = "res-err-msg";
    p.textContent = entry.error;
    card.appendChild(p);
  } else {
    const ta = document.createElement("textarea");
    ta.className = "res-text";
    ta.value = entry.text;
    ta.setAttribute("aria-label", `Extracted text for ${entry.name}`);
    ta.addEventListener("input", () => {
      entry.text = ta.value;
      updateBatchBar();
    });
    card.appendChild(ta);
  }

  resultsList.prepend(card);
}

// Enhance image/canvas for cleaner OCR on dim phone photos (grayscale + contrast stretch)
function enhanceCanvas(sourceCanvas) {
  const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const d = imgData.data;
  const contrast = 1.4;
  const factor = (259 * (contrast * 100 + 255)) / (255 * (259 - contrast * 100));
  for (let i = 0; i < d.length; i += 4) {
    const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = Math.max(0, Math.min(255, factor * (gray - 128) + 128));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(imgData, 0, 0);
  return sourceCanvas;
}

function loadImageToCanvas(file, doEnhance) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      resolve(doEnhance ? enhanceCanvas(c) : c);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image file."));
    };
    img.src = url;
  });
}

async function processFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  if (isBusy) {
    showToast("Wait for current batch to finish");
    return;
  }

  isBusy = true;
  isCancelled = false;
  progressPanel.hidden = false;
  const lang = langSelect.value || "eng";
  const doEnhance = enhanceToggle.checked;
  const forceOcr = forceOcrToggle.checked;
  const pdfScale = parseFloat(scaleSelect.value) || 2;

  let worker = null;
  let workerLang = null;

  async function ensureWorker(onStatus) {
    if (worker && workerLang === lang) return worker;
    if (worker) await worker.terminate();
    onStatus(`Loading ${lang.toUpperCase()} OCR model...`);
    worker = await createWorker(lang, 1, {
      logger: (m) => {
        if (m.status === "recognizing text" && typeof m.progress === "number") {
          setProgress(m.progress * 100, undefined, `Recognizing text (${Math.round(m.progress * 100)}%)`);
        }
      },
    });
    workerLang = lang;
    return worker;
  }

  try {
    for (let i = 0; i < files.length; i++) {
      if (isCancelled) {
        showToast("Batch cancelled");
        break;
      }
      const file = files[i];
      const prefix = `File ${i + 1} of ${files.length}: ${file.name}`;
      setProgress((i / files.length) * 100, prefix, "Inspecting file...");

      const kind = detectKind(file);
      let thumbUrl = null;
      if (kind === "image") {
        thumbUrl = URL.createObjectURL(file);
      }

      try {
        if (kind === "unknown") {
          throw new Error("Unsupported file type. Use PDF, PNG, JPG, WebP, GIF, BMP, or TIFF.");
        }

        if (kind === "image") {
          const w = await ensureWorker((s) => setProgress(10, prefix, s));
          const canvas = await loadImageToCanvas(file, doEnhance);
          setProgress(25, prefix, "Running OCR...");
          const { data } = await w.recognize(canvas);
          const entry = {
            id: crypto.randomUUID(),
            name: file.name || "pasted-image.png",
            text: (data.text || "").trim(),
            source: `Image OCR (${lang})`,
            confidence: typeof data.confidence === "number" ? data.confidence : null,
            error: null,
            thumbUrl,
          };
          results.unshift(entry);
          renderResultCard(entry);
        } else {
          const buf = await file.arrayBuffer();
          const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
          let fullText = "";
          let source = "PDF Text";
          let confidence = null;

          if (!forceOcr) {
            for (let p = 1; p <= pdf.numPages; p++) {
              if (isCancelled) break;
              setProgress((p / pdf.numPages) * 100, prefix, `Reading PDF page ${p}/${pdf.numPages}`);
              const page = await pdf.getPage(p);
              const content = await page.getTextContent();
              const pageText = content.items.map((it) => it.str).join(" ").trim();
              if (pageText) fullText += (fullText ? "\n\n" : "") + pageText;
            }
          }

          if ((!fullText || fullText.length < 40 || forceOcr) && !isCancelled) {
            const w = await ensureWorker((s) => setProgress(10, prefix, s));
            source = `PDF OCR (${pdf.numPages}p, ${lang})`;
            fullText = "";
            let confSum = 0;
            for (let p = 1; p <= pdf.numPages; p++) {
              if (isCancelled) break;
              setProgress(((p - 1) / pdf.numPages) * 100, prefix, `OCR rendering page ${p}/${pdf.numPages}...`);
              const page = await pdf.getPage(p);
              const vp = page.getViewport({ scale: pdfScale });
              const c = document.createElement("canvas");
              c.width = vp.width;
              c.height = vp.height;
              const ctx = c.getContext("2d");
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, c.width, c.height);
              await page.render({ canvasContext: ctx, viewport: vp }).promise;
              if (doEnhance) enhanceCanvas(c);
              const { data } = await w.recognize(c);
              confSum += typeof data.confidence === "number" ? data.confidence : 0;
              fullText += (fullText ? "\n\n" : "") + (data.text || "").trim();
            }
            if (pdf.numPages > 0) confidence = confSum / pdf.numPages;
          }

          if (!isCancelled) {
            const entry = {
              id: crypto.randomUUID(),
              name: file.name,
              text: fullText.trim(),
              source,
              confidence,
              error: null,
              thumbUrl: null,
            };
            results.unshift(entry);
            renderResultCard(entry);
          }
        }
      } catch (err) {
        const entry = {
          id: crypto.randomUUID(),
          name: file.name || "unknown",
          text: "",
          source: "Error",
          confidence: null,
          error: err.message || "Unexpected OCR error.",
          thumbUrl,
        };
        results.unshift(entry);
        renderResultCard(entry);
      }

      updateBatchBar();
    }

    if (!isCancelled) {
      setProgress(100, "Done", `Processed ${files.length} file${files.length === 1 ? "" : "s"}`);
      showToast(`Finished ${files.length} file${files.length === 1 ? "" : "s"}`);
    }
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {}
    }
    isBusy = false;
    fileInput.value = "";
    setTimeout(() => {
      if (!isBusy) progressPanel.hidden = true;
    }, 900);
  }
}

// Event wiring
browseBtn.addEventListener("click", () => fileInput.click());
addMoreBtn.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (e) => processFiles(e.target.files));
cancelBtn.addEventListener("click", () => {
  isCancelled = true;
  progSub.textContent = "Stopping after current step...";
});

// Paste from clipboard (Ctrl+V & button)
window.addEventListener("paste", (e) => {
  const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
  const imgs = items
    .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
    .map((it) => it.getAsFile())
    .filter(Boolean);
  if (imgs.length) {
    e.preventDefault();
    const renamed = imgs.map(
      (f, i) => new File([f], `clipboard-${Date.now()}-${i + 1}.png`, { type: f.type || "image/png" })
    );
    processFiles(renamed);
  }
});

pasteBtn.addEventListener("click", async () => {
  if (!navigator.clipboard || !navigator.clipboard.read) {
    showToast("Press Ctrl+V to paste an image");
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    const files = [];
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith("image/"));
      if (imgType) {
        const blob = await item.getType(imgType);
        files.push(new File([blob], `clipboard-${Date.now()}.png`, { type: imgType }));
      }
    }
    if (!files.length) {
      showToast("No image found in clipboard");
      return;
    }
    processFiles(files);
  } catch {
    showToast("Clipboard blocked — press Ctrl+V instead");
  }
});

// Global drag & drop
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragDepth++;
  document.body.classList.add("drag-over");
  dropzone.classList.add("is-active");
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("dragleave", (e) => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    document.body.classList.remove("drag-over");
    dropzone.classList.remove("is-active");
  }
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("drag-over");
  dropzone.classList.remove("is-active");
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
    processFiles(e.dataTransfer.files);
  }
});

// Batch actions
copyAllBtn.addEventListener("click", () => {
  const combined = results
    .filter((r) => !r.error)
    .map((r) => `=== ${r.name} ===\n${r.text}`)
    .join("\n\n");
  if (!combined) return showToast("Nothing to copy");
  copyText(combined, "Copied all extracted text");
});

downloadAllBtn.addEventListener("click", () => {
  const combined = results
    .filter((r) => !r.error)
    .map((r) => `=== ${r.name} ===\n${r.text}`)
    .join("\n\n");
  if (!combined) return showToast("Nothing to download");
  downloadFile(`hexaro-ocr-${new Date().toISOString().slice(0, 10)}.txt`, combined);
});

clearAllBtn.addEventListener("click", () => {
  results.forEach((r) => {
    if (r.thumbUrl) URL.revokeObjectURL(r.thumbUrl);
  });
  results = [];
  resultsList.innerHTML = "";
  updateBatchBar();
  showToast("Cleared results");
});
