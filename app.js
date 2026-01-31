import { createWorker } from 'https://esm.sh/tesseract.js@5.0.4';
import * as pdfjsLib from 'https://esm.sh/pdfjs-dist@4.0.379/build/pdf.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://esm.sh/pdfjs-dist@4.0.379/build/pdf.worker.mjs';

const uploadArea = document.getElementById('upload-area');
const fileInput = document.getElementById('file-input');
const processing = document.getElementById('processing');
const resultArea = document.getElementById('result-area');
const statusText = document.getElementById('status');
const resultsContainer = document.getElementById('results-container');
const newBtn = document.getElementById('new-btn');

let fileResults = [];

uploadArea.addEventListener('click', () => fileInput.click());

// Drag and drop support
uploadArea.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadArea.style.borderColor = '#000';
  uploadArea.style.background = '#f5f5f5';
});

uploadArea.addEventListener('dragleave', (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadArea.style.borderColor = '';
  uploadArea.style.background = '';
});

uploadArea.addEventListener('drop', (e) => {
  e.preventDefault();
  e.stopPropagation();
  uploadArea.style.borderColor = '';
  uploadArea.style.background = '';
  
  const files = Array.from(e.dataTransfer.files);
  if (files.length === 0) return;
  
  processFiles(files);
});

fileInput.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files);
  if (files.length === 0) return;
  
  await processFiles(files);
});

async function processFiles(files) {
  showProcessing();
  fileResults = [];
  resultsContainer.innerHTML = '';
  
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      statusText.textContent = `Processing file ${i + 1}/${files.length}: ${file.name}`;
      
      const text = await processFile(file);
      
      // Add result to UI immediately
      addFileResult(file, text);
    }
    
    showResult();
  } catch (error) {
    alert('Error processing files: ' + error.message);
    reset();
  }
}

async function processFile(file) {
  if (file.type === 'application/pdf') {
    return await processPDF(file);
  } else if (file.type.startsWith('image/')) {
    return await processImage(file);
  } else {
    throw new Error('Unsupported file type');
  }
}

async function processPDF(file) {
  statusText.textContent = `Working on ${file.name} - Reading PDF...`;
  
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  
  let fullText = '';
  let hasText = false;
  
  for (let i = 1; i <= pdf.numPages; i++) {
    const remaining = pdf.numPages - i;
    statusText.textContent = `Working on ${file.name} - Page ${i}/${pdf.numPages} done, ${remaining} remaining`;
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map(item => item.str).join(' ');
    
    if (pageText.trim().length > 0) {
      hasText = true;
      fullText += pageText + '\n\n';
    }
  }
  
  // If no text found, use OCR
  if (!hasText || fullText.trim().length < 50) {
    statusText.textContent = `Working on ${file.name} - Running OCR...`;
    fullText = await ocrPDF(file, pdf);
  }
  
  return fullText.trim();
}

async function ocrPDF(file, pdf) {
  const worker = await createWorker('eng');
  let fullText = '';
  
  for (let i = 1; i <= pdf.numPages; i++) {
    const remaining = pdf.numPages - i;
    statusText.textContent = `Working on ${file.name} - OCR page ${i}/${pdf.numPages} done, ${remaining} remaining`;
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    
    await page.render({ canvasContext: ctx, viewport }).promise;
    
    const { data } = await worker.recognize(canvas);
    fullText += data.text + '\n\n';
  }
  
  await worker.terminate();
  return fullText;
}

async function processImage(file) {
  statusText.textContent = `Working on ${file.name} - Running OCR...`;
  
  const worker = await createWorker('eng');
  const { data } = await worker.recognize(file);
  await worker.terminate();
  
  return data.text.trim();
}

function addFileResult(file, text) {
  fileResults.push({ file, text });
  
  const resultDiv = document.createElement('div');
  resultDiv.className = 'file-result';
  
  const header = document.createElement('div');
  header.className = 'file-result-header';
  header.textContent = file.name;
  
  const textDiv = document.createElement('div');
  textDiv.className = 'file-result-text';
  textDiv.textContent = text;
  
  const actions = document.createElement('div');
  actions.className = 'file-result-actions';
  
  const copyBtn = document.createElement('button');
  copyBtn.className = 'btn-small';
  copyBtn.textContent = 'Copy';
  copyBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(text);
    const original = copyBtn.textContent;
    copyBtn.textContent = 'Copied!';
    setTimeout(() => copyBtn.textContent = original, 1500);
  });
  
  const downloadBtn = document.createElement('button');
  downloadBtn.className = 'btn-small';
  downloadBtn.textContent = 'Download';
  downloadBtn.addEventListener('click', () => {
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const filename = file.name.replace(/\.[^/.]+$/, '') + '.txt';
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  });
  
  actions.appendChild(copyBtn);
  actions.appendChild(downloadBtn);
  
  resultDiv.appendChild(header);
  resultDiv.appendChild(textDiv);
  resultDiv.appendChild(actions);
  
  resultsContainer.appendChild(resultDiv);
}

function showProcessing() {
  uploadArea.classList.add('hidden');
  resultArea.classList.add('hidden');
  processing.classList.remove('hidden');
}

function showResult() {
  processing.classList.add('hidden');
  resultArea.classList.remove('hidden');
}

function reset() {
  processing.classList.add('hidden');
  resultArea.classList.add('hidden');
  uploadArea.classList.remove('hidden');
  fileInput.value = '';
  fileResults = [];
  resultsContainer.innerHTML = '';
}

newBtn.addEventListener('click', reset);