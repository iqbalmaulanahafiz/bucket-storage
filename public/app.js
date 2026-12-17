let state = {
  buckets: [],
  activeBucket: null,
  currentPath: '',
  searchQuery: ''
};

// Elemen DOM
const bucketListEl = document.getElementById('bucket-list');
const storageSummaryEl = document.getElementById('storage-summary');
const currentBucketTitleEl = document.getElementById('current-bucket-title');
const breadcrumbsEl = document.getElementById('breadcrumbs');
const dropzonePathEl = document.getElementById('dropzone-path');
const itemsContainerEl = document.getElementById('items-container');
const searchInputEl = document.getElementById('search-input');
const dropzoneEl = document.getElementById('dropzone');
const fileInputEl = document.getElementById('file-input');

// Modal elements
const modalOverlayEl = document.getElementById('modal-overlay');
const modalTitleEl = document.getElementById('modal-title');
const modalInputEl = document.getElementById('modal-input');
const modalCancelEl = document.getElementById('modal-cancel');
const modalConfirmEl = document.getElementById('modal-confirm');
const toastEl = document.getElementById('toast');

let modalCallback = null;

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  setTimeout(() => toastEl.classList.add('hidden'), 3000);
}

function openModal(title, placeholder, onConfirm) {
  modalTitleEl.textContent = title;
  modalInputEl.placeholder = placeholder;
  modalInputEl.value = '';
  modalCallback = onConfirm;
  modalOverlayEl.classList.remove('hidden');
  modalInputEl.focus();
}

function closeModal() {
  modalOverlayEl.classList.add('hidden');
  modalCallback = null;
}

modalCancelEl.addEventListener('click', closeModal);
modalConfirmEl.addEventListener('click', () => {
  const val = modalInputEl.value.trim();
  if (modalCallback) modalCallback(val);
  closeModal();
});
modalInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') modalConfirmEl.click();
});

async function fetchBuckets() {
  const res = await fetch('/api/buckets');
  const data = await res.json();
  state.buckets = data.buckets || [];

  bucketListEl.innerHTML = '';
  state.buckets.forEach((b) => {
    const div = document.createElement('div');
    div.className = `bucket-item ${state.activeBucket === b.name ? 'active' : ''}`;
    div.innerHTML = `<span>${b.name}</span><span class="bucket-count">${b.fileCount}</span>`;
    div.addEventListener('click', () => selectBucket(b.name));
    bucketListEl.appendChild(div);
  });

  storageSummaryEl.textContent = `Total terpakai: ${formatBytes(data.totalSize)} di ${data.totalBuckets} bucket`;

  if (!state.activeBucket && state.buckets.length > 0) {
    selectBucket(state.buckets[0].name);
  } else if (state.buckets.length === 0) {
    state.activeBucket = null;
    currentBucketTitleEl.textContent = 'Belum ada bucket';
    itemsContainerEl.innerHTML = '<div class="empty-state">Silakan buat bucket terlebih dahulu.</div>';
  }
}

function selectBucket(name) {
  state.activeBucket = name;
  state.currentPath = '';
  state.searchQuery = '';
  searchInputEl.value = '';
  renderHeader();
  fetchBuckets();
  fetchItems();
}

function renderHeader() {
  currentBucketTitleEl.textContent = state.activeBucket || 'Pilih bucket';
  const pathDisplay = state.currentPath ? `${state.activeBucket}/${state.currentPath}/` : `${state.activeBucket}/`;
  dropzonePathEl.textContent = state.activeBucket ? pathDisplay : '...';

  breadcrumbsEl.innerHTML = '';
  if (!state.activeBucket) return;

  const rootSpan = document.createElement('span');
  rootSpan.textContent = state.activeBucket;
  rootSpan.addEventListener('click', () => {
    state.currentPath = '';
    state.searchQuery = '';
    searchInputEl.value = '';
    renderHeader();
    fetchItems();
  });
  breadcrumbsEl.appendChild(rootSpan);

  if (state.currentPath) {
    const parts = state.currentPath.split('/').filter(Boolean);
    let acc = '';
    parts.forEach((p) => {
      acc = acc ? `${acc}/${p}` : p;
      const sep = document.createTextNode(' / ');
      breadcrumbsEl.appendChild(sep);
      const sp = document.createElement('span');
      sp.textContent = p;
      const targetPath = acc;
      sp.addEventListener('click', () => {
        state.currentPath = targetPath;
        renderHeader();
        fetchItems();
      });
      breadcrumbsEl.appendChild(sp);
    });
  }
}

async function fetchItems() {
  if (!state.activeBucket) return;
  const params = new URLSearchParams();
  if (state.currentPath) params.set('path', state.currentPath);
  if (state.searchQuery) params.set('q', state.searchQuery);

  const res = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}/items?${params.toString()}`);
  const data = await res.json();

  if (!data.items || data.items.length === 0) {
    itemsContainerEl.innerHTML = data.isSearch
      ? `<div class="empty-state">Tidak ditemukan hasil untuk kata kunci "<strong>${data.query}</strong>".</div>`
      : '<div class="empty-state">Folder ini kosong. Unggah file atau buat folder baru.</div>';
    return;
  }

  const table = document.createElement('table');
  table.className = 'items-table';
  table.innerHTML = `
    <thead>
      <tr>
        <th>Nama</th>
        <th>Ukuran</th>
        <th>Aksi</th>
      </tr>
    </thead>
    <tbody></tbody>
  `;
  const tbody = table.querySelector('tbody');

  data.items.forEach((item) => {
    const tr = document.createElement('tr');
    const icon = item.type === 'folder' ? '📁' : '📄';
    const pathHint = data.isSearch && item.parentPath ? `<span class="item-path-hint">Lokasi: ${state.activeBucket}/${item.parentPath}</span>` : '';

    tr.innerHTML = `
      <td>
        <button class="item-name-btn" data-type="${item.type}" data-path="${item.path}">
          <span>${icon}</span> <span>${item.name}</span>
        </button>
        ${pathHint}
      </td>
      <td>${item.type === 'folder' ? '-' : formatBytes(item.size)}</td>
      <td class="action-links"></td>
    `;

    tr.querySelector('.item-name-btn').addEventListener('click', () => {
      if (item.type === 'folder') {
        state.currentPath = item.path;
        state.searchQuery = '';
        searchInputEl.value = '';
        renderHeader();
        fetchItems();
      } else {
        window.location.href = `/api/buckets/${encodeURIComponent(state.activeBucket)}/download?path=${encodeURIComponent(item.path)}`;
      }
    });

    const actionsTd = tr.querySelector('.action-links');
    if (item.type === 'file') {
      const dlBtn = document.createElement('button');
      dlBtn.className = 'link-btn';
      dlBtn.textContent = 'Unduh';
      dlBtn.addEventListener('click', () => {
        window.location.href = `/api/buckets/${encodeURIComponent(state.activeBucket)}/download?path=${encodeURIComponent(item.path)}`;
      });
      actionsTd.appendChild(dlBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'link-btn danger';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', async () => {
      if (!confirm(`Hapus "${item.name}"?`)) return;
      const delRes = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}/items?path=${encodeURIComponent(item.path)}`, {
        method: 'DELETE'
      });
      const delData = await delRes.json();
      showToast(delData.message || delData.error);
      fetchBuckets();
      fetchItems();
    });
    actionsTd.appendChild(delBtn);

    tbody.appendChild(tr);
  });

  itemsContainerEl.innerHTML = '';
  itemsContainerEl.appendChild(table);
}

// Event Listeners
document.getElementById('btn-create-bucket').addEventListener('click', () => {
  openModal('Buat Bucket Baru', 'contoh: bucket-ujian', async (name) => {
    if (!name) return;
    const res = await fetch('/api/buckets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error);
    showToast(`Bucket ${data.name} dibuat`);
    state.activeBucket = data.name;
    state.currentPath = '';
    await fetchBuckets();
    renderHeader();
    fetchItems();
  });
});

document.getElementById('btn-new-folder').addEventListener('click', () => {
  if (!state.activeBucket) return;
  openModal('Buat Folder Baru', 'contoh: Data Mahasiswa', async (name) => {
    if (!name) return;
    const res = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}/folders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, path: state.currentPath })
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error);
    showToast(`Folder ${data.name} dibuat`);
    fetchItems();
  });
});

document.getElementById('btn-delete-bucket').addEventListener('click', async () => {
  if (!state.activeBucket) return;
  if (!confirm(`Yakin ingin menghapus bucket "${state.activeBucket}" beserta seluruh isinya?`)) return;
  const res = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}`, { method: 'DELETE' });
  const data = await res.json();
  showToast(data.message || data.error);
  state.activeBucket = null;
  state.currentPath = '';
  await fetchBuckets();
  renderHeader();
  fetchItems();
});

document.getElementById('btn-upload-trigger').addEventListener('click', () => {
  if (!state.activeBucket) return;
  fileInputEl.click();
});

fileInputEl.addEventListener('change', async (e) => {
  await uploadFiles(e.target.files);
  fileInputEl.value = '';
});

async function uploadFiles(fileList) {
  if (!state.activeBucket || !fileList.length) return;
  const formData = new FormData();
  for (const file of fileList) {
    formData.append('files', file);
  }
  const params = new URLSearchParams();
  if (state.currentPath) params.set('path', state.currentPath);

  const res = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}/upload?${params.toString()}`, {
    method: 'POST',
    body: formData
  });
  const data = await res.json();
  if (!res.ok) return showToast(data.error);
  showToast(data.message);
  fetchBuckets();
  fetchItems();
}

// Drag & Drop
dropzoneEl.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzoneEl.classList.add('dragover');
});
dropzoneEl.addEventListener('dragleave', () => {
  dropzoneEl.classList.remove('dragover');
});
dropzoneEl.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropzoneEl.classList.remove('dragover');
  await uploadFiles(e.dataTransfer.files);
});

// Pencarian dengan debounce
let searchTimer = null;
searchInputEl.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.searchQuery = e.target.value.trim();
    fetchItems();
  }, 250);
});

// Init
fetchBuckets();
