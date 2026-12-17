const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Gunakan folder storage lokal, atau /tmp/storage jika berjalan di environment serverless (seperti Vercel)
const isServerless = !!process.env.VERCEL || process.env.NODE_ENV === 'production';
const STORAGE_ROOT = isServerless ? path.join('/tmp', 'storage') : path.join(__dirname, 'storage');

if (!fs.existsSync(STORAGE_ROOT)) {
  fs.mkdirSync(STORAGE_ROOT, { recursive: true });
}

// Inisialisasi 5 bucket wajib & struktur folder default sesuai soal UAS
const DEFAULT_STRUCTURE = {
  'bucket-akademik': ['Data Mahasiswa', 'Data Nilai', 'Kartu_Rencana_Studi', 'Transkrip_Nilai'],
  'bucket-dosen': ['Data Dosen', 'RPS', 'Materi_Pengajaran'],
  'bucket-materi': ['Pertemuan_1-7', 'Pertemuan_8-14', 'Modul_Praktikum'],
  'bucket-administrasi': ['Surat_Masuk', 'Surat_Keluar', 'SK_Akademik'],
  'bucket-arsip': ['Arsip_2024', 'Arsip_2025', 'Arsip_2026']
};

function initializeBuckets() {
  for (const [bucket, folders] of Object.entries(DEFAULT_STRUCTURE)) {
    const bucketPath = path.join(STORAGE_ROOT, bucket);
    if (!fs.existsSync(bucketPath)) {
      fs.mkdirSync(bucketPath, { recursive: true });
    }
    for (const folder of folders) {
      const folderPath = path.join(bucketPath, folder);
      if (!fs.existsSync(folderPath)) {
        fs.mkdirSync(folderPath, { recursive: true });
      }
    }
  }
}

initializeBuckets();

// Helper untuk menghitung ukuran & jumlah file secara rekursif
function getDirStats(dirPath) {
  let fileCount = 0;
  let totalSize = 0;
  if (!fs.existsSync(dirPath)) return { fileCount, totalSize };

  const items = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const item of items) {
    const fullPath = path.join(dirPath, item.name);
    if (item.isDirectory()) {
      const sub = getDirStats(fullPath);
      fileCount += sub.fileCount;
      totalSize += sub.totalSize;
    } else if (item.isFile()) {
      fileCount += 1;
      totalSize += fs.statSync(fullPath).size;
    }
  }
  return { fileCount, totalSize };
}

// Validasi path agar tidak keluar dari STORAGE_ROOT (mencegah Path Traversal)
function safeResolve(...segments) {
  const target = path.resolve(STORAGE_ROOT, ...segments);
  if (!target.startsWith(path.resolve(STORAGE_ROOT))) {
    throw new Error('Invalid path');
  }
  return target;
}

// Konfigurasi Multer untuk upload file
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      try {
        const bucket = req.params.bucket;
        const folderPath = req.query.path || '';
        const dest = safeResolve(bucket, folderPath);
        if (!fs.existsSync(dest)) {
          fs.mkdirSync(dest, { recursive: true });
        }
        cb(null, dest);
      } catch (err) {
        cb(err);
      }
    },
    filename: (req, file, cb) => {
      // Sanitasi nama file sederhana
      const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._\- ]/g, '_');
      cb(null, safeName);
    }
  }),
  limits: { fileSize: 20 * 1024 * 1024 }, // Maks 20 MB per file
  fileFilter: (req, file, cb) => {
    const allowedExt = ['.pdf', '.docx', '.xlsx', '.jpg', '.jpeg', '.png', '.txt'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedExt.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Format file tidak didukung. Gunakan PDF, DOCX, XLSX, atau JPG.'));
    }
  }
});

// ================= API ENDPOINTS =================

// 1. Ambil daftar semua bucket beserta statistik
app.get('/api/buckets', (req, res) => {
  try {
    const entries = fs.readdirSync(STORAGE_ROOT, { withFileTypes: true });
    const buckets = entries
      .filter((e) => e.isDirectory())
      .map((e) => {
        const stats = getDirStats(path.join(STORAGE_ROOT, e.name));
        return {
          name: e.name,
          fileCount: stats.fileCount,
          size: stats.totalSize
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const totalSize = buckets.reduce((acc, b) => acc + b.size, 0);
    res.json({ buckets, totalSize, totalBuckets: buckets.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Buat bucket baru
app.post('/api/buckets', (req, res) => {
  try {
    const rawName = (req.body.name || '').trim().toLowerCase().replace(/[^a-z0-9\-_]/g, '-');
    if (!rawName) return res.status(400).json({ error: 'Nama bucket tidak boleh kosong.' });

    const bucketPath = safeResolve(rawName);
    if (fs.existsSync(bucketPath)) {
      return res.status(409).json({ error: 'Bucket sudah ada.' });
    }
    fs.mkdirSync(bucketPath, { recursive: true });
    res.status(201).json({ message: 'Bucket berhasil dibuat.', name: rawName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Hapus bucket
app.delete('/api/buckets/:bucket', (req, res) => {
  try {
    const bucketPath = safeResolve(req.params.bucket);
    if (!fs.existsSync(bucketPath)) {
      return res.status(404).json({ error: 'Bucket tidak ditemukan.' });
    }
    fs.rmSync(bucketPath, { recursive: true, force: true });
    res.json({ message: 'Bucket berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. List isi folder/bucket + fitur pencarian (opsional ?q=...)
app.get('/api/buckets/:bucket/items', (req, res) => {
  try {
    const bucket = req.params.bucket;
    const subPath = req.query.path || '';
    const searchQuery = (req.query.q || '').trim().toLowerCase();

    const baseDir = safeResolve(bucket, subPath);
    if (!fs.existsSync(baseDir)) {
      return res.status(404).json({ error: 'Folder atau bucket tidak ditemukan.' });
    }

    // Jika ada kata kunci pencarian, cari secara rekursif di seluruh bucket
    if (searchQuery) {
      const results = [];
      const bucketRoot = safeResolve(bucket);

      function walk(dir, relPrefix = '') {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
          if (entry.name.toLowerCase().includes(searchQuery)) {
            const stat = fs.statSync(fullPath);
            results.push({
              name: entry.name,
              type: entry.isDirectory() ? 'folder' : 'file',
              size: entry.isDirectory() ? 0 : stat.size,
              modifiedAt: stat.mtime,
              path: relPath,
              parentPath: relPrefix
            });
          }
          if (entry.isDirectory()) {
            walk(fullPath, relPath);
          }
        }
      }

      walk(bucketRoot);
      return res.json({ items: results, isSearch: true, query: searchQuery });
    }

    // Listing normal untuk folder saat ini
    const entries = fs.readdirSync(baseDir, { withFileTypes: true });
    const items = entries
      .map((entry) => {
        const fullPath = path.join(baseDir, entry.name);
        const stat = fs.statSync(fullPath);
        const relPath = subPath ? `${subPath}/${entry.name}` : entry.name;
        return {
          name: entry.name,
          type: entry.isDirectory() ? 'folder' : 'file',
          size: entry.isDirectory() ? 0 : stat.size,
          modifiedAt: stat.mtime,
          path: relPath,
          parentPath: subPath
        };
      })
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    res.json({ items, isSearch: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Buat folder baru di dalam bucket
app.post('/api/buckets/:bucket/folders', (req, res) => {
  try {
    const bucket = req.params.bucket;
    const parentPath = req.body.path || '';
    const folderName = (req.body.name || '').trim().replace(/[\\/:*?"<>|]/g, '_');

    if (!folderName) return res.status(400).json({ error: 'Nama folder tidak boleh kosong.' });

    const targetDir = safeResolve(bucket, parentPath, folderName);
    if (fs.existsSync(targetDir)) {
      return res.status(409).json({ error: 'Folder sudah ada.' });
    }
    fs.mkdirSync(targetDir, { recursive: true });
    res.status(201).json({ message: 'Folder berhasil dibuat.', name: folderName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Upload file (mendukung multiple files / drag & drop)
app.post('/api/buckets/:bucket/upload', (req, res) => {
  upload.array('files', 10)(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'Tidak ada file yang dipilih.' });
    }
    res.status(201).json({
      message: `${req.files.length} file berhasil diunggah.`,
      files: req.files.map((f) => f.filename)
    });
  });
});

// 7. Download file
app.get('/api/buckets/:bucket/download', (req, res) => {
  try {
    const filePath = safeResolve(req.params.bucket, req.query.path || '');
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      return res.status(404).json({ error: 'File tidak ditemukan.' });
    }
    res.download(filePath);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. Hapus file atau folder
app.delete('/api/buckets/:bucket/items', (req, res) => {
  try {
    const targetPath = safeResolve(req.params.bucket, req.query.path || '');
    if (!fs.existsSync(targetPath)) {
      return res.status(404).json({ error: 'Item tidak ditemukan.' });
    }
    fs.rmSync(targetPath, { recursive: true, force: true });
    res.json({ message: 'Item berhasil dihapus.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback ke index.html untuk SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server Bucket Storage berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
