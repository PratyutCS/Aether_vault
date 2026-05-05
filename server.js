const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const MEDIA_DIR = path.join(__dirname, 'media');
const VALID_EXT = new Set([
    '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.tiff', '.tif', '.avif', '.ico', '.heic', '.heif',
    '.mp4', '.webm', '.mov', '.avi', '.mkv', '.m4v', '.ogv', '.wmv', '.flv', '.3gp'
]);

const MIME = {
    '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
    '.svg': 'image/svg+xml', '.tiff': 'image/tiff', '.tif': 'image/tiff',
    '.avif': 'image/avif', '.ico': 'image/x-icon', '.heic': 'image/heic', '.heif': 'image/heif',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo', '.mkv': 'video/x-matroska', '.m4v': 'video/x-m4v',
    '.ogv': 'video/ogg', '.wmv': 'video/x-ms-wmv', '.flv': 'video/x-flv', '.3gp': 'video/3gpp'
};

function scanFolders() {
    if (!fs.existsSync(MEDIA_DIR)) {
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
        return [];
    }
    const folders = [];
    for (const entry of fs.readdirSync(MEDIA_DIR, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            folders.push(entry.name);
        }
    }
    return folders;
}

function scanMedia(targetFolder) {
    if (!fs.existsSync(MEDIA_DIR) || !targetFolder) return [];
    
    const files = [];
    const targetDir = path.join(MEDIA_DIR, targetFolder);
    
    if (!fs.existsSync(targetDir)) return [];

    function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(full);
            } else if (VALID_EXT.has(path.extname(entry.name).toLowerCase())) {
                const relativePath = path.relative(MEDIA_DIR, full);
                const encodedPath = relativePath.split(path.sep).map(encodeURIComponent).join('/');
                files.push('/media/' + encodedPath);
            }
        }
    }
    walk(targetDir);
    files.sort();
    return files;
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    
    // API: List folders
    if (url.pathname === '/api/folders') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(scanFolders()));
        return;
    }

    // API: List images in a folder
    if (url.pathname === '/api/images') {
        const folder = url.searchParams.get('folder');
        const all = scanMedia(folder);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ total: all.length, items: all }));
        return;
    }

    // Static files
    let filePath = path.join(__dirname, url.pathname === '/' ? 'index.html' : url.pathname);
    try {
        filePath = decodeURIComponent(filePath);
    } catch (err) {
        res.writeHead(400);
        res.end('Bad Request: Malformed URI');
        return;
    }

    if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const stat = fs.statSync(filePath);

    if (stat.isDirectory()) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }

    // Range support for video
    if (req.headers.range && (ext === '.mp4' || ext === '.webm' || ext === '.mov')) {
        const range = req.headers.range.replace(/bytes=/, '').split('-');
        const start = parseInt(range[0]);
        const end = range[1] ? parseInt(range[1]) : stat.size - 1;
        res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': mime
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
        const headers = { 'Content-Type': mime, 'Content-Length': stat.size };
        if (['.html', '.css', '.js'].includes(ext)) {
            headers['Cache-Control'] = 'no-store';
        }
        res.writeHead(200, headers);
        fs.createReadStream(filePath).pipe(res);
    }
});

server.listen(PORT, () => {
    const count = scanFolders().length;
    console.log(`\n  ⚡ Nebula Rim Gallery running at http://localhost:${PORT}`);
    console.log(`  📂 Media dir: ${MEDIA_DIR}`);
    console.log(`  📁 ${count} folders found (auto-detects changes)\n`);
});
